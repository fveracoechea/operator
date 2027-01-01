import {Schema} from 'effect'

import {RunId, StepRecordKey} from './schemas.ts'

export class StepRecordMissing extends Schema.TaggedError<StepRecordMissing>()(
  'Workflow.StepRecordMissing',
  {
    workflow: Schema.String,
    step: Schema.String,
    key: StepRecordKey,
  }
) {
  override get message() {
    return `No Step Record replays ${this.workflow}/${this.step}, and strict mode runs no Step.`
  }
}

export class RunExists extends Schema.TaggedError<RunExists>()(
  'Workflow.RunExists',
  {runId: RunId, folder: Schema.String}
) {
  override get message() {
    return `Run ${this.runId} already exists at ${this.folder}. Pick another --run-id, or --continue it.`
  }
}

export class RunNotFound extends Schema.TaggedError<RunNotFound>()(
  'Workflow.RunNotFound',
  {runId: RunId, folder: Schema.String}
) {
  override get message() {
    return `No run ${this.runId} at ${this.folder}.`
  }
}

export class SpawnFailed extends Schema.TaggedError<SpawnFailed>()(
  'Workflow.SpawnFailed',
  {
    workflow: Schema.String,
    runId: RunId,
    exitCode: Schema.Int,
    stderr: Schema.String,
    folder: Schema.optionalKey(Schema.String),
  }
) {
  override get message() {
    const failure = `operator workflow ${this.workflow} exited with ${this.exitCode}: ${this.stderr.trim()}`
    return this.folder === undefined
      ? failure
      : `${failure}\nRun folder: ${this.folder}`
  }
}

export class RunInputInvalid extends Schema.TaggedError<RunInputInvalid>()(
  'Workflow.RunInputInvalid',
  {runId: RunId, folder: Schema.String, message: Schema.String}
) {}
