import {Runtime, Schema} from 'effect'
import {CliError} from 'effect/cli'

import {REVIEWED_FIELD} from './schemas.ts'

/** The exit code of a check Command whose project settings do not decode. */
const INVALID_SETTINGS_EXIT = 3

export class NoConfig extends Schema.TaggedError<NoConfig>()(
  'Oxlint.NoConfig',
  {
    root: Schema.String,
    files: Schema.Array(Schema.String),
  }
) {
  override get message() {
    return `no oxlint config, such as ${this.files.join(', ')}`
  }
}

export class NotInstalled extends Schema.TaggedError<NotInstalled>()(
  'Oxlint.NotInstalled',
  {root: Schema.String}
) {
  override get message() {
    return 'oxlint is not installed in node_modules'
  }
}

export class PrintConfigFailed extends Schema.TaggedError<PrintConfigFailed>()(
  'Oxlint.PrintConfigFailed',
  {output: Schema.String}
) {
  override get message() {
    return `oxlint --print-config failed: ${this.output}`
  }
}

export class InvalidLayout extends Schema.TaggedError<InvalidLayout>()(
  'Oxlint.InvalidLayout',
  {config: Schema.String, reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = INVALID_SETTINGS_EXIT

  override get message() {
    return `settings.operator in ${this.config} is not valid: ${this.reason}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** The exit code when a project lacks the reviewed version or the lockfile. */
const NOT_CONFIGURED_EXIT = 3

/** The exit code when the registry cannot be asked, so drift is unknown. */
const UNREACHABLE_EXIT = 2

/** The exit code of an installed oxlint nobody reviewed. */
const UNREVIEWED_EXIT = 4

/** The exit code of an oxlint the registry has moved past. */
const BEHIND_EXIT = 5

/** The exit code of a rule-changes run that could not finish. */
const RULE_CHANGES_EXIT = 1

/** Not drift, so the `oxlint-drift` action fails the job without a comment. */
export class NotConfigured extends Schema.TaggedError<NotConfigured>()(
  'Oxlint.NotConfigured',
  {
    root: Schema.String,
    missing: Schema.Literals([
      'reviewed-version',
      'parsable-manifest',
      'lockfile',
      'locked-oxlint',
    ]),
    reason: Schema.optionalKey(Schema.String),
  }
) {
  readonly [Runtime.errorExitCode] = NOT_CONFIGURED_EXIT

  override get message() {
    if (this.missing === 'lockfile') return `no bun.lock under ${this.root}`
    if (this.missing === 'locked-oxlint')
      return `bun.lock under ${this.root} pins no oxlint`
    if (this.missing === 'parsable-manifest')
      return `could not read package.json under ${this.root}: ${this.reason}`
    return [
      `no reviewed oxlint version under ${this.root}.`,
      `Add a "${REVIEWED_FIELD}" field to package.json, for example`,
      `"${REVIEWED_FIELD}": "1.85.0", set to the installed oxlint version`,
      'once its rule changes are reviewed.',
    ].join('\n')
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

export class RegistryUnreachable extends Schema.TaggedError<RegistryUnreachable>()(
  'Oxlint.RegistryUnreachable',
  {output: Schema.String}
) {
  readonly [Runtime.errorExitCode] = UNREACHABLE_EXIT

  override get message() {
    return `bun info oxlint version failed:\n${this.output}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** Not logged when it ends a run, since the drift report already printed. */
export class UnreviewedBump extends Schema.TaggedError<UnreviewedBump>()(
  'Oxlint.UnreviewedBump',
  {installed: Schema.String, reviewed: Schema.String}
) {
  readonly [Runtime.errorExitCode] = UNREVIEWED_EXIT

  readonly [Runtime.errorReported] = false

  override get message() {
    return `oxlint ${this.installed} is installed, but ${this.reviewed} is the reviewed version`
  }
}

/** Not logged when it ends a run, since the drift report already printed. */
export class FallingBehind extends Schema.TaggedError<FallingBehind>()(
  'Oxlint.FallingBehind',
  {installed: Schema.String, latest: Schema.String}
) {
  readonly [Runtime.errorExitCode] = BEHIND_EXIT

  readonly [Runtime.errorReported] = false

  override get message() {
    return `oxlint ${this.installed} is installed, and the registry has ${this.latest}`
  }
}

export class ReleasesUnreachable extends Schema.TaggedError<ReleasesUnreachable>()(
  'Oxlint.ReleasesUnreachable',
  {reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = RULE_CHANGES_EXIT

  override get message() {
    return `could not read the oxlint releases from GitHub: ${this.reason}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** A range with more releases than one run reads, each of them a model session. */
export class TooManyReleases extends Schema.TaggedError<TooManyReleases>()(
  'Oxlint.TooManyReleases',
  {
    reviewed: Schema.String,
    installed: Schema.String,
    releases: Schema.Int,
    limit: Schema.Int,
  }
) {
  readonly [Runtime.errorExitCode] = RULE_CHANGES_EXIT

  override get message() {
    return `${this.releases} oxlint releases lie after the reviewed ${this.reviewed} and up to the installed ${this.installed}, more than the ${this.limit} one run reads. Set reviewed-oxlint-version to a later version you reviewed, or bump oxlint in smaller steps.`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

export class ReleaseUnread extends Schema.TaggedError<ReleaseUnread>()(
  'Oxlint.ReleaseUnread',
  {version: Schema.String, reason: Schema.String}
) {
  readonly [Runtime.errorExitCode] = RULE_CHANGES_EXIT

  override get message() {
    return `the oxlint-release-reader gave no valid report for oxlint ${this.version}: ${this.reason}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}
