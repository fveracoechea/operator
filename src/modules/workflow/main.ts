import type {PrivateWriteFailed} from '../../lib/files.ts'
import type {GitFailed} from '../git/main.ts'
import type {
  RunExists,
  RunInputInvalid,
  RunNotFound,
  SpawnFailed,
  StepRecordMissing,
} from './errors.ts'
import type {
  ArtifactInput,
  Codec,
  ContinueRunInput,
  RunEnd,
  RunInput,
  RunResult,
  StartInput,
  StepOptions,
} from './make.ts'
import type {SpawnInput, SpawnResult} from './spawn.ts'
import type {Option, Schema} from 'effect'

import {Context, Effect, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {finished, make} from './make.ts'
import {checkRunner, runnerFlags, unrecorded, withRunner} from './runner.ts'
import {
  ChosenRunId,
  Cli,
  CurrentRunId,
  CurrentShard,
  Directory,
  HandOff,
  operatorFolder,
  Records,
  Steps,
} from './settings.ts'
import {StepRecords} from './step-records/main.ts'

/** A Workflow file's one export. */
export interface WorkflowDefinition<
  I extends Codec,
  O extends Codec,
  E = unknown,
  R = unknown,
> {
  readonly name: string
  readonly summary: string
  readonly input: I
  readonly result: O
  readonly run: (input: I['Type']) => Effect.Effect<O['Type'], E, R>
}

/**
 * `step` replays a Step from its record or runs and records it, `artifact`
 * writes a file into the running run's folder, `run` and `continueRun` own the
 * run folder and end with `HandedOff` at the Step a hand-off leaves to a later
 * job, which never resumes, `start` runs or continues one from a Command's
 * runner flags and ends with none after it printed that Step and the run
 * folder, and `spawn` runs a Workflow as its own `operator` process.
 */
export interface WorkflowShape {
  readonly step: <S extends Codec, E, R>(
    options: StepOptions<S>,
    effect: Effect.Effect<S['Type'], E, R>
  ) => Effect.Effect<S['Type'], E | StepRecordMissing | GitFailed, R>
  readonly artifact: (input: ArtifactInput) => Effect.Effect<string>
  readonly privateArtifact: (
    input: ArtifactInput
  ) => Effect.Effect<string, PrivateWriteFailed>
  readonly run: <I extends Codec, O extends Codec, E, R>(
    input: RunInput<I, O, E, R>
  ) => Effect.Effect<RunEnd<O['Type']>, E | RunExists, R>
  readonly continueRun: <I extends Codec, O extends Codec, E, R>(
    input: ContinueRunInput<I, O, E, R>
  ) => Effect.Effect<RunEnd<O['Type']>, E | RunNotFound | RunInputInvalid, R>
  readonly start: <I extends Codec, O extends Codec, E, R>(
    input: StartInput<I, O, E, R>
  ) => Effect.Effect<
    Option.Option<RunResult<O['Type']>>,
    E | RunExists | RunNotFound | RunInputInvalid | Schema.SchemaError,
    R
  >
  readonly spawn: <I extends Codec, O extends Codec, E, R>(
    input: SpawnInput<I, O, E, R>
  ) => Effect.Effect<SpawnResult<O['Type']>, SpawnFailed>
}

export class Workflow extends Context.Service<Workflow, WorkflowShape>()(
  'operator/modules/workflow/Workflow'
) {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([
      StepRecords.layerIn(Effect.map(Directory, operatorFolder)),
      Git.layer,
    ])
  )
  static readonly layerMemory = this.layerNoDeps.pipe(
    Layer.provide(StepRecords.layerMemory)
  )
  static readonly Records = Records
  static readonly Steps = Steps
  static readonly HandOff = HandOff
  static readonly finished = finished
  static readonly Shard = CurrentShard
  static readonly RunId = ChosenRunId
  static readonly CurrentRunId = CurrentRunId
  static readonly Directory = Directory
  static readonly Cli = Cli
  static readonly runnerFlags = runnerFlags
  static readonly checkRunner = checkRunner
  static readonly withRunner = withRunner
  static readonly unrecorded = unrecorded
}

export {
  RunExists,
  RunInputInvalid,
  RunNotFound,
  SpawnFailed,
  StepRecordMissing,
} from './errors.ts'
export type {CheckRunnerInput, RunnerConfig} from './runner.ts'
export type {
  ArtifactInput,
  Codec,
  ContinueRunInput,
  HandedOff,
  RunEnd,
  RunInput,
  RunResult,
  StartInput,
  StepOptions,
} from './make.ts'
export type {SpawnInput, SpawnResult} from './spawn.ts'
export {RecordsMode, RunId, Shard, StepRecordKey} from './schemas.ts'
