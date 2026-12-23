import {Runtime, Schema} from 'effect'
import {CliError} from 'effect/cli'

/** The exit code `InvalidSettings` has, for a check that could not run. */
const NO_PROJECT_EXIT = 3

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()(
  'Structure.ProjectNotFound',
  {root: Schema.String}
) {
  readonly [Runtime.errorExitCode] = NO_PROJECT_EXIT

  override get message() {
    return `The project root is not a folder: ${this.root}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}
