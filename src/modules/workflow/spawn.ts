import type {ProfileName} from '../domain-specific-agents/main.ts'
import type {Codec, WorkflowDefinition} from './main.ts'
import type {RunId} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {SpawnFailed} from './errors.ts'
import {newRunId} from './new-run-id.ts'
import {Cli, operatorFolder} from './settings.ts'

interface SpawnOf<I extends Codec, O extends Codec, E, R> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly cwd: string
  readonly profile: ProfileName
}

/** A new run of the Workflow on `input`. */
interface Start<I extends Codec, O extends Codec, E, R> extends SpawnOf<
  I,
  O,
  E,
  R
> {
  readonly input: I['Type']
}

/** An earlier run resumed from its Step Records, with the Command's own flags. */
interface Continue<I extends Codec, O extends Codec, E, R> extends SpawnOf<
  I,
  O,
  E,
  R
> {
  readonly continue: RunId
  readonly flags?: readonly string[]
}

export type SpawnInput<I extends Codec, O extends Codec, E, R> =
  | Start<I, O, E, R>
  | Continue<I, O, E, R>

/**
 * A finished child run: what it printed, the files in its run folder, and its
 * `result.json` decoded.
 */
export interface SpawnResult<A> {
  readonly runId: RunId
  readonly folder: string
  readonly summary: string
  readonly files: readonly string[]
  readonly result: A
}

/** The run a spawn writes to, and the arguments that name it. */
const runOf = Effect.fn('Workflow.runOf')(function* <
  I extends Codec,
  O extends Codec,
  E,
  R,
>(input: SpawnInput<I, O, E, R>) {
  if ('continue' in input)
    return {
      runId: input.continue,
      args: ['--continue', input.continue, ...(input.flags ?? [])],
    }
  const runId = yield* newRunId
  const json = yield* Schema.encodeEffect(
    Schema.fromJsonString(input.definition.input)
  )(input.input).pipe(Effect.orDie)
  return {runId, args: ['--run-id', runId, '--input', json]}
})

/**
 * Runs the Workflow as `operator workflow <name>` with the Profile its caller
 * names in its own process, as CI does, so its sessions never run in the
 * caller's process; an interrupted spawn kills the process.
 */
export const spawn = Effect.fn('Workflow.spawn')(function* <
  I extends Codec,
  O extends Codec,
  E,
  R,
>(input: SpawnInput<I, O, E, R>) {
  const {definition} = input
  const cwd = yield* Files.canonical({root: input.cwd, path: '.'})
  const {runId, args} = yield* runOf(input)
  const cli = yield* Cli
  const ran = yield* Subprocess.run({
    cmd: [
      ...cli,
      'workflow',
      definition.name,
      '--profile',
      input.profile,
      ...args,
    ],
    cwd,
  })
  const folder = `${operatorFolder(cwd)}/runs/${runId}`
  const resultPath = `${folder}/result.json`
  if (ran.exitCode !== 0) {
    const hasResult = yield* Files.exists(resultPath)
    return yield* new SpawnFailed({
      workflow: definition.name,
      runId,
      exitCode: ran.exitCode,
      stderr: ran.stderr,
      ...(hasResult ? {folder} : {}),
    })
  }
  const result = yield* Files.readJson({
    path: resultPath,
    schema: Schema.toCodecJson(definition.result),
  }).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie)
  const entries = yield* Files.entries(folder)
  return {
    runId,
    folder,
    summary: ran.stdout.trim(),
    files: entries
      .filter(entry => entry.isFile)
      .map(entry => `${folder}/${entry.name}`)
      .toSorted(),
    result,
  } satisfies SpawnResult<O['Type']>
})
