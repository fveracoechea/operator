import {Runtime, Schema} from 'effect'

/** The exit code of every check Command that reports a finding. */
const FINDINGS_EXIT = 2

/**
 * Not logged when it ends a run, since the Command's report already printed
 * every finding.
 */
export class FindingsFound extends Schema.TaggedError<FindingsFound>()(
  'Check.FindingsFound',
  {check: Schema.String, count: Schema.Int}
) {
  readonly [Runtime.errorExitCode] = FINDINGS_EXIT

  readonly [Runtime.errorReported] = false

  override get message() {
    return `${this.check}: ${this.count} ${this.count === 1 ? 'finding' : 'findings'}.`
  }
}
