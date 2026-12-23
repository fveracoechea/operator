import {Runtime, Schema} from 'effect'
import {CliError} from 'effect/cli'

/** The exit code of a usage error, as `effect/cli` gives one. */
const USAGE_EXIT = 1

/** The exit code of survivors, `untested` units or `not tested` units. */
const FINDINGS_EXIT = 2

/** The exit code of a unit that Stryker could not finish. */
const NOT_RUN_EXIT = 4

/**
 * A named file that does not exist, that operator never mutates, or that is a
 * test with no unit beside it.
 */
export class FileNotMutable extends Schema.TaggedError<FileNotMutable>()(
  'MutationTesting.FileNotMutable',
  {file: Schema.String, reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = USAGE_EXIT

  override get message() {
    return this.reason
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** A `since` or `base` ref that shares no history with HEAD. */
export class NoMergeBase extends Schema.TaggedError<NoMergeBase>()(
  'MutationTesting.NoMergeBase',
  {ref: Schema.String, reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = USAGE_EXIT

  override get message() {
    return `no merge base with '${this.ref}': ${this.reason}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** Not logged when it ends a run, since the report already printed them. */
export class SurvivorsFound extends Schema.TaggedError<SurvivorsFound>()(
  'MutationTesting.SurvivorsFound',
  {count: Schema.Int}
) {
  readonly [Runtime.errorExitCode] = FINDINGS_EXIT

  readonly [Runtime.errorReported] = false
}

/** Not logged when it ends a run, since each failure is already on stderr. */
export class UnitsNotRun extends Schema.TaggedError<UnitsNotRun>()(
  'MutationTesting.UnitsNotRun',
  {failures: Schema.Array(Schema.String)}
) {
  readonly [Runtime.errorExitCode] = NOT_RUN_EXIT

  readonly [Runtime.errorReported] = false

  override get message() {
    return this.failures.at(-1) ?? 'a unit did not run'
  }
}
