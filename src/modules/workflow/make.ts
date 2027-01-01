import type {WorkflowDefinition, WorkflowShape} from './main.ts'
import type {RunnerConfig} from './runner.ts'
import type {RecordsMode, RunId, StepRecordKey} from './schemas.ts'

import {Clock, Console, Deferred, Effect, Option, Ref, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Git} from '../git/main.ts'
import {admit} from './admit.ts'
import {
  RunExists,
  RunInputInvalid,
  RunNotFound,
  StepRecordMissing,
} from './errors.ts'
import {canonical, isRecordOf, keyOf} from './key.ts'
import {newRunId} from './new-run-id.ts'
import {withRunner} from './runner.ts'
import {
  ChosenRunId,
  CurrentFolder,
  CurrentRunId,
  CurrentWorkflow,
  Directory,
  HandOff,
  HandOffStep,
  operatorFolder,
  Records,
  SelectionStarted,
  Steps,
} from './settings.ts'
import {signed} from './signature.ts'
import {spawn} from './spawn.ts'
import {StepRecords} from './step-records/main.ts'

/** A Schema that needs no service to decode or encode. */
export type Codec = Schema.Codec<unknown, unknown>

export interface StepOptions<S extends Codec> {
  readonly name: string
  readonly input: unknown
  readonly success: S
  readonly version: number
}

export interface RunInput<I extends Codec, O extends Codec, E, R> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly input: I['Type']
}

export interface ContinueRunInput<I extends Codec, O extends Codec, E, R> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly runId: RunId
}

/**
 * A Workflow Command's parsed runner flags, and the input its own flags give
 * when `--input` and `--continue` are left out.
 */
export interface StartInput<I extends Codec, O extends Codec, E, R> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly runner: RunnerConfig<I['Type']>
  readonly fromFlags: unknown
}

export interface ArtifactInput {
  readonly name: string
  readonly text: string
}

export interface RunResult<A> {
  readonly _tag: 'Finished'
  readonly runId: RunId
  readonly folder: string
  readonly result: A
}

/** A run that ended at `step`, which a later job runs from the run folder. */
export interface HandedOff {
  readonly _tag: 'HandedOff'
  readonly runId: RunId
  readonly folder: string
  readonly workflow: string
  readonly step: string
}

/** How a run ended: with its result, or at a hand-off to a later job. */
export type RunEnd<A> = RunResult<A> | HandedOff

/**
 * The result of a run that no hand-off ended, as every run without
 * `Workflow.HandOff` is.
 */
export function finished<A>(end: RunEnd<A>): RunResult<A> {
  if (end._tag === 'HandedOff')
    throw new Error(`Run ${end.runId} handed off at ${end.step}`)
  return end
}

interface StepInput<S extends Codec, E, R> {
  readonly options: StepOptions<S>
  readonly effect: Effect.Effect<S['Type'], E, R>
}

interface ExecuteInput<I extends Codec, O extends Codec, E, R> {
  readonly runId: RunId
  readonly folder: string
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly input: I['Type']
}

/** A file name in the run folder, never a path out of it. */
const ARTIFACT_NAME = /^[\w-][\w.-]*$/u

const folderOf = Effect.fnUntraced(function* (runId: RunId) {
  const directory = yield* Directory
  return `${operatorFolder(directory)}/runs/${runId}`
})

/** The mode a Step runs in: a Step outside the selected Steps only replays. */
const modeOf = Effect.fnUntraced(function* (step: string) {
  const steps = yield* Steps
  const records = yield* Records
  if (Option.isSome(steps) && !steps.value.includes(step))
    return 'strict' satisfies RecordsMode
  return records
})

/** Notes that a selected Step started, which a later hand-off needs. */
const markSelected = Effect.fnUntraced(function* (step: string) {
  const steps = yield* Steps
  const started = yield* SelectionStarted
  if (Option.isSome(steps) && steps.value.includes(step))
    yield* Option.match(started, {
      onNone: () => Effect.void,
      onSome: ref => Ref.set(ref, true),
    })
})

interface MissInput {
  readonly workflow: string
  readonly step: string
  readonly key: StepRecordKey
}

/**
 * A strict miss: the job's hand-off once a selected Step started, which ends
 * the run and never resumes the Step, and a missing record otherwise.
 */
const missed = Effect.fnUntraced(function* (input: MissInput) {
  const {workflow, step, key} = input
  const handOff = yield* HandOff
  const started = yield* SelectionStarted
  const selection = yield* Steps
  const handsOff =
    handOff &&
    Option.isSome(selection) &&
    !selection.value.includes(step) &&
    Option.isSome(started) &&
    (yield* Ref.get(started.value))
  const ending = yield* HandOffStep
  if (handsOff && Option.isSome(ending)) {
    yield* Deferred.succeed(ending.value, step)
    return yield* Effect.never
  }
  return yield* new StepRecordMissing({workflow, step, key})
})

const ignoreOperatorFolder = Effect.fnUntraced(function* () {
  const directory = yield* Directory
  const path = `${operatorFolder(directory)}/.gitignore`
  if (!(yield* Files.exists(path))) yield* Files.writeText({path, text: '*\n'})
})

export const make = Effect.gen(function* () {
  const store = yield* StepRecords
  const records = yield* signed(store)
  const git = yield* Git
  const build = yield* PackageRoot.build

  const step = Effect.fn('Workflow.step')(function* <S extends Codec, E, R>(
    input: StepInput<S, E, R>
  ) {
    const {options, effect} = input
    const {name, success, version} = options
    const current = yield* CurrentWorkflow
    if (Option.isNone(current))
      return yield* Effect.die(
        new Error('Workflow.step runs only inside Workflow.run')
      )
    const workflow = current.value
    const tree = yield* git.treeHash({cwd: yield* Directory})
    const parts = {
      workflow,
      step: name,
      input: canonical(options.input),
      version,
      build,
      tree,
    }
    const key = yield* keyOf(parts)
    yield* markSelected(name)
    const mode = yield* modeOf(name)
    const codec = Schema.toCodecJson(success)
    if (mode !== 'fresh') {
      const read = yield* records.read(key)
      const record =
        Option.isSome(read) && (yield* isRecordOf({record: read.value, key}))
          ? read
          : Option.none()
      const replayed = Option.flatMap(record, ({result}) =>
        Schema.decodeOption(codec)(result)
      )
      if (Option.isSome(replayed)) {
        yield* Effect.logInfo(`Step ${workflow}/${name} replayed`)
        return replayed.value
      }
    }
    if (mode === 'strict') return yield* missed({workflow, step: name, key})
    const startedAt = yield* Clock.currentTimeMillis
    const result = yield* effect
    const endedAt = yield* Clock.currentTimeMillis
    const encoded = yield* Schema.encodeEffect(codec)(result).pipe(Effect.orDie)
    yield* records.write({key, parts, result: encoded, startedAt, endedAt})
    yield* Effect.logInfo(`Step ${workflow}/${name} ran`)
    return result
  })

  const execute = Effect.fnUntraced(function* <
    I extends Codec,
    O extends Codec,
    E,
    R,
  >(input: ExecuteInput<I, O, E, R>) {
    const {definition, runId, folder} = input
    const started = yield* Ref.make(false)
    const handOff = yield* Deferred.make<string>()
    const ended = yield* definition
      .run(input.input)
      .pipe(
        Effect.provideService(CurrentWorkflow, Option.some(definition.name)),
        Effect.provideService(CurrentFolder, Option.some(folder)),
        Effect.provideService(CurrentRunId, Option.some(runId)),
        Effect.provideService(SelectionStarted, Option.some(started)),
        Effect.provideService(HandOffStep, Option.some(handOff)),
        Effect.asSome,
        Effect.raceFirst(Deferred.await(handOff).pipe(Effect.as(Option.none())))
      )
    if (Option.isNone(ended)) {
      const workflow = definition.name
      const at = yield* Deferred.await(handOff)
      return {
        _tag: 'HandedOff',
        runId,
        folder,
        workflow,
        step: at,
      } satisfies HandedOff
    }
    const result = ended.value
    yield* Files.writeJson({
      path: `${folder}/result.json`,
      schema: Schema.toCodecJson(definition.result),
      value: result,
    }).pipe(Effect.orDie)
    return {_tag: 'Finished', runId, folder, result} satisfies RunResult<
      O['Type']
    >
  })

  const run = Effect.fn('Workflow.run')(function* <
    I extends Codec,
    O extends Codec,
    E,
    R,
  >(input: RunInput<I, O, E, R>) {
    const {definition} = input
    const chosen = yield* ChosenRunId
    const runId = Option.isSome(chosen) ? chosen.value : yield* newRunId
    const folder = yield* folderOf(runId)
    if (yield* Files.exists(`${folder}/input.json`))
      return yield* new RunExists({runId, folder})
    yield* ignoreOperatorFolder()
    yield* Files.writeJson({
      path: `${folder}/input.json`,
      schema: Schema.toCodecJson(definition.input),
      value: input.input,
    }).pipe(Effect.orDie)
    return yield* execute({definition, input: input.input, runId, folder})
  })

  const continueRun = Effect.fn('Workflow.continueRun')(function* <
    I extends Codec,
    O extends Codec,
    E,
    R,
  >(input: ContinueRunInput<I, O, E, R>) {
    const {definition, runId} = input
    const folder = yield* folderOf(runId)
    const stored = yield* Files.readJson({
      path: `${folder}/input.json`,
      schema: Schema.toCodecJson(definition.input),
    }).pipe(
      Effect.catchTag('SchemaError', error =>
        Effect.fail(
          new RunInputInvalid({runId, folder, message: error.message})
        )
      )
    )
    if (Option.isNone(stored)) return yield* new RunNotFound({runId, folder})
    return yield* execute({definition, input: stored.value, runId, folder})
  })

  const start = Effect.fn('Workflow.start')(function* <
    I extends Codec,
    O extends Codec,
    E,
    R,
  >(input: StartInput<I, O, E, R>) {
    const {definition, runner, fromFlags} = input
    const settings = withRunner(runner)
    if (Option.isSome(runner.admit))
      yield* admit({records, workflow: definition.name, ...runner.admit.value})
    const end = Option.isSome(runner.continue)
      ? yield* continueRun({
          definition,
          runId: runner.continue.value,
        }).pipe(settings)
      : yield* run({
          definition,
          input: Option.isSome(runner.input)
            ? runner.input.value
            : yield* Schema.decodeUnknownEffect(definition.input)(fromFlags),
        }).pipe(settings)
    if (end._tag === 'Finished') return Option.some(end)
    yield* Console.log(
      `Ran the selected Steps of ${end.workflow}. ${end.step} has no Step Record yet, so a later job runs it.\nRun folder: ${end.folder}`
    )
    return Option.none<RunResult<O['Type']>>()
  })

  const artifactPath = Effect.fnUntraced(function* (name: string) {
    const folder = yield* CurrentFolder
    if (Option.isNone(folder))
      return yield* Effect.die(
        new Error('Workflow.artifact runs only inside Workflow.run')
      )
    if (!ARTIFACT_NAME.test(name))
      return yield* Effect.die(new Error(`Not an artifact file name: ${name}`))
    return `${folder.value}/${name}`
  })

  return {
    step: (options, effect) => step({options, effect}),
    artifact: ({name, text}) =>
      artifactPath(name).pipe(
        Effect.tap(path => Files.writeText({path, text}))
      ),
    privateArtifact: ({name, text}) =>
      artifactPath(name).pipe(
        Effect.tap(path => Files.replacePrivate({path, text}))
      ),
    run,
    continueRun,
    start,
    spawn,
  } satisfies WorkflowShape
})
