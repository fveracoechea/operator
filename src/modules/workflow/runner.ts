import type {Codec} from './make.ts'

import {Effect, Option, Schema, SchemaTransformation} from 'effect'
import {CliError, Flag} from 'effect/cli'

import {OpenCodeService} from '../../lib/opencode-service.ts'
import {
  DomainSpecificAgents,
  ModelSource,
  ProfileName,
} from '../domain-specific-agents/main.ts'
import {StepRecordMissing} from './errors.ts'
import {Admission, RecordsMode, RunId, Shard} from './schemas.ts'
import {
  ChosenRunId,
  CurrentShard,
  Directory,
  HandOff,
  Records,
  Steps,
} from './settings.ts'

/** `k/n`, shard `k` of `n`. */
const ShardFromString = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\d+\/\d+$/u)),
  Schema.decodeTo(
    Shard.pipe(
      Schema.check(
        Schema.makeFilter(({index, count}) => index <= count, {
          expected: 'a shard k/n with k at most n',
        })
      )
    ),
    SchemaTransformation.transform({
      decode: text => {
        const [index = '', count = ''] = text.split('/')
        return {index: Number(index), count: Number(count)}
      },
      encode: ({index, count}) => `${index}/${count}`,
    })
  )
)

/** `<step>=<folder>`, split at the first `=`. */
const AdmissionFromString = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[\w-]+=./u)),
  Schema.decodeTo(
    Admission,
    SchemaTransformation.transform({
      decode: text => {
        const at = text.indexOf('=')
        return {step: text.slice(0, at), from: text.slice(at + 1)}
      },
      encode: ({step, from}) => `${step}=${from}`,
    })
  )
)

/** The flags every Workflow subcommand takes, which never enter its input. */
export function runnerFlags<I extends Codec>(input: I) {
  return {
    input: Flag.String('input').pipe(
      Flag.withSchema(Schema.fromJsonString(input)),
      Flag.withDescription(
        'The whole input as JSON, instead of the Workflow flags'
      ),
      Flag.optional
    ),
    profile: Flag.Literals('profile', ProfileName.literals).pipe(
      Flag.withDescription(
        'The tool rights of the Domain-specific Agents: local, or ci as CI runs them'
      ),
      Flag.withDefault('local' as const)
    ),
    modelSource: Flag.Literals('model-source', ModelSource.literals).pipe(
      Flag.withDescription(
        'Model source: service (the signed-in OpenCode default), subscription (Claude Code login), or api-key (ANTHROPIC_API_KEY); defaults to service locally and api-key in ci'
      ),
      Flag.withFallbackConfig(DomainSpecificAgents.modelSourceVariable),
      Flag.optional
    ),
    records: Flag.Literals('records', RecordsMode.literals).pipe(
      Flag.withDescription(
        'resume replays or runs, strict only replays, fresh only runs'
      ),
      Flag.withDefault('resume' as const)
    ),
    steps: Flag.String('steps').pipe(
      Flag.withDescription(
        'The Steps to run, comma separated; the others replay strictly'
      ),
      Flag.atLeast(0)
    ),
    handOff: Flag.Boolean('hand-off').pipe(
      Flag.withDescription(
        'Ends the run at the first unselected Step with no record, once a selected Step started, so a later job runs the rest'
      ),
      Flag.withDefault(false)
    ),
    shard: Flag.String('shard').pipe(
      Flag.withSchema(ShardFromString),
      Flag.withDescription('k/n, the share of a fan-out Step to run'),
      Flag.optional
    ),
    admit: Flag.String('admit').pipe(
      Flag.withSchema(AdmissionFromString),
      Flag.withDescription(
        '<step>=<folder>: before the run, takes the Step Records of that one Step from a folder of untrusted records, and no other record in it'
      ),
      Flag.optional
    ),
    runId: Flag.String('run-id').pipe(
      Flag.withSchema(RunId),
      Flag.withDescription('The id of the new run'),
      Flag.optional
    ),
    continue: Flag.String('continue').pipe(
      Flag.withSchema(RunId),
      Flag.withDescription('Runs an earlier run again on its stored input'),
      Flag.optional
    ),
  }
}

export interface RunnerConfig<A> {
  readonly input: Option.Option<A>
  readonly profile: ProfileName
  readonly modelSource: Option.Option<ModelSource>
  readonly records: RecordsMode
  readonly steps: readonly string[]
  readonly handOff: boolean
  readonly shard: Option.Option<Shard>
  readonly admit: Option.Option<Admission>
  readonly runId: Option.Option<RunId>
  readonly continue: Option.Option<RunId>
}

export interface CheckRunnerInput {
  readonly runner: RunnerConfig<unknown>
  readonly workflowFlags: readonly string[]
}

/** Why the runner flags give a run's input twice, if they do. */
function conflictOf(input: CheckRunnerInput) {
  const {runner, workflowFlags} = input
  const hasInput = Option.isSome(runner.input)
  if (runner.profile === 'ci' && modelSourceOf(runner) === 'service')
    return 'The service model source requires --profile local; ci uses an embedded host.'
  if (runner.handOff && runner.steps.length === 0)
    return '--hand-off ends the run after the Steps --steps selects, so it needs --steps.'
  if (Option.isSome(runner.continue)) {
    if (runner.handOff)
      return '--hand-off ends a new run for a later CI job, so it takes no --continue.'
    if (hasInput || workflowFlags.length > 0)
      return '--continue runs on the stored input, so it takes no --input or Workflow flags.'
    if (Option.isSome(runner.runId))
      return '--continue names the run, so it takes no --run-id.'
    if (runner.records === 'fresh')
      return '--continue replays the Steps that finished, so it takes no --records fresh. Start a new run to run every Step again.'
    return undefined
  }
  if (hasInput && workflowFlags.length > 0)
    return `--input is the whole input, so it takes no Workflow flags (${workflowFlags.join(', ')}).`
  return undefined
}

/** Fails on an input given twice. */
export const checkRunner = Effect.fn('Workflow.checkRunner')(function* (
  input: CheckRunnerInput
) {
  const message = conflictOf(input)
  if (message !== undefined)
    return yield* new CliError.ValidationError({message})
  return undefined
})

function modelSourceOf(runner: RunnerConfig<unknown>): ModelSource {
  return Option.getOrElse(runner.modelSource, () =>
    runner.profile === 'local' ? 'service' : 'api-key'
  )
}

/** Hands the runner flags to the runner as its settings. */
export function withRunner(runner: RunnerConfig<unknown>) {
  const steps = runner.steps.flatMap(names => names.split(',')).filter(Boolean)
  const shard = Option.getOrElse(
    runner.shard,
    () => new Shard({index: 1, count: 1})
  )
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const directory = yield* Directory
      const selected = yield* Effect.cached(OpenCodeService.select(directory))
      return yield* effect.pipe(
        Effect.provideService(Records, runner.records),
        Effect.provideService(
          Steps,
          steps.length === 0 ? Option.none() : Option.some(steps)
        ),
        Effect.provideService(HandOff, runner.handOff),
        Effect.provideService(CurrentShard, shard),
        Effect.provideService(ChosenRunId, runner.runId),
        Effect.provideService(OpenCodeService.selected, selected),
        Effect.provideService(DomainSpecificAgents.Profile, runner.profile),
        Effect.provideService(
          DomainSpecificAgents.ModelSource,
          modelSourceOf(runner)
        )
      )
    })
}

const isMissing = Schema.is(StepRecordMissing)

/**
 * In a job that selects its Steps, a Step that another job left no record of
 * gives `orElse`; any other run still fails with the missing record.
 */
export function unrecorded<B>(orElse: (missing: StepRecordMissing) => B) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.catchIf(isMissing, missing =>
        Effect.gen(function* () {
          const steps = yield* Steps
          if (Option.isNone(steps)) return yield* missing
          return orElse(missing)
        })
      )
    )
}
