import type {AgentReport} from '../domain-specific-agents/main.ts'
import type {ProjectLayout} from '../lint-rules/main.ts'
import type {ConfigUnreadable} from '../project/main.ts'
import type {DriftInput} from './drift.ts'
import type {
  FallingBehind,
  InvalidLayout,
  NoConfig,
  NotConfigured,
  NotInstalled,
  PrintConfigFailed,
  RegistryUnreachable,
  ReleasesUnreachable,
  UnreviewedBump,
} from './errors.ts'
import type {LayoutInput, RulesInput, VersionsInput} from './make.ts'
import type {OxlintRules, ReleaseNotes, VersionRange} from './schemas.ts'
import type {Effect, Option} from 'effect'

import {Context, Layer} from 'effect'
import {FetchHttpClient} from 'effect/http'

import {Project} from '../project/main.ts'
import {CONFIG_FILES, make} from './make.ts'
import {RELEASE_READER, releaseSession} from './release-reader.ts'
import {markdown, render} from './render.ts'
import {ReleaseReport} from './schemas.ts'
import {GitHubToken, ReleasesUrl} from './settings.ts'

export type OxlintError =
  | NoConfig
  | NotInstalled
  | PrintConfigFailed
  | ConfigUnreadable

export type DriftError =
  | NotConfigured
  | RegistryUnreachable
  | UnreviewedBump
  | FallingBehind

export interface OxlintShape {
  readonly rules: (input: RulesInput) => Effect.Effect<OxlintRules, OxlintError>
  readonly layout: (
    input: LayoutInput
  ) => Effect.Effect<
    Option.Option<ProjectLayout>,
    ConfigUnreadable | InvalidLayout
  >
  readonly drift: (input: DriftInput) => Effect.Effect<void, DriftError>
  readonly versions: (
    input: VersionsInput
  ) => Effect.Effect<VersionRange, NotConfigured>
  readonly releaseNotes: (
    range: VersionRange
  ) => Effect.Effect<readonly ReleaseNotes[], ReleasesUnreachable>
}

/**
 * A project's oxlint: its config, read the way oxlint itself resolves it, the
 * `settings.operator` Layout the config file sets, the version it pins against
 * the reviewed and the latest one, and the rule changes of the releases
 * between, which the oxlint-release-reader reads and `render` checks and
 * merges.
 */
export class Oxlint extends Context.Service<Oxlint, OxlintShape>()(
  'operator/modules/oxlint/Oxlint'
) {
  static readonly configFiles = CONFIG_FILES
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    // oxlint-disable-next-line effecttsgo/unstable-api-usage -- effect/http is unstable as effect/cli is, and operator pins effect exactly
    Layer.provide([Project.layer, FetchHttpClient.layer])
  )
  static readonly ReleasesUrl = ReleasesUrl
  static readonly GitHubToken = GitHubToken
  static readonly releaseReader: AgentReport = {
    id: RELEASE_READER,
    report: ReleaseReport,
  }
  static readonly releaseSession = releaseSession
  static readonly render = render
  static readonly markdown = markdown
}

export type {DriftInput} from './drift.ts'
export {
  FallingBehind,
  InvalidLayout,
  NoConfig,
  NotConfigured,
  NotInstalled,
  PrintConfigFailed,
  RegistryUnreachable,
  ReleaseUnread,
  ReleasesUnreachable,
  TooManyReleases,
  UnreviewedBump,
} from './errors.ts'
export type {LayoutInput, RulesInput, VersionsInput} from './make.ts'
export type {ReadRelease, RenderInput} from './render.ts'
export {
  ChangedRule,
  OxlintRules,
  OxlintVersion,
  Override,
  ReleaseNotes,
  ReleaseReport,
  RuleChange,
  RuleChangesReport,
  VersionRange,
} from './schemas.ts'
