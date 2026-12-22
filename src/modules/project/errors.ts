import {Runtime, Schema} from 'effect'
import {CliError} from 'effect/cli'

/** The exit code of every check Command whose project settings do not decode. */
const INVALID_SETTINGS_EXIT = 3

export class InvalidSettings extends Schema.TaggedError<InvalidSettings>()(
  'Project.InvalidSettings',
  {key: Schema.String, reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = INVALID_SETTINGS_EXIT

  override get message() {
    return `The operator.${this.key} settings are not valid: ${this.reason}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

export class ConfigUnreadable extends Schema.TaggedError<ConfigUnreadable>()(
  'Project.ConfigUnreadable',
  {file: Schema.String, reason: Schema.String}
) {
  override get message() {
    return this.reason
  }
}
