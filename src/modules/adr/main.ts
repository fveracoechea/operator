import type {AgentReport} from '../domain-specific-agents/main.ts'
import type {GitFailed} from '../git/main.ts'
import type {GitHubError} from '../github/main.ts'
import type {
  BaseNotFound,
  NoDefaultBase,
  NoMergeBase,
} from '../review-target/main.ts'
import type {
  ChangesInput,
  DiffInput,
  GateInput,
  Live,
  LiveInput,
  PublishInput,
} from './make.ts'
import type {AdrChanges, AdrEntry, Published} from './schemas.ts'
import type {Effect, Option, Scope} from 'effect'

import {Context, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {CRITIC, criticSession, redacted, redactedReason} from './critic.ts'
import {make} from './make.ts'
import {conclude, failsCheck, markdown, summary} from './outcome.ts'
import {CriticReport} from './schemas.ts'

/**
 * `gate` denies an edit under `docs/adr` through links and in any case, and
 * the rest are the deterministic Steps of ADR review around the adr-critic.
 */
export interface AdrShape {
  readonly gate: (input: GateInput) => Effect.Effect<Option.Option<string>>
  readonly diff: (
    input: DiffInput
  ) => Effect.Effect<
    AdrChanges,
    GitFailed | GitHubError | BaseNotFound | NoDefaultBase | NoMergeBase
  >
  readonly numbering: (
    input: ChangesInput
  ) => Effect.Effect<readonly AdrEntry[], GitFailed>
  readonly workspace: (
    input: ChangesInput
  ) => Effect.Effect<string, GitFailed, Scope.Scope>
  readonly live: (input: LiveInput) => Effect.Effect<Live, GitHubError>
  readonly publish: (
    input: PublishInput
  ) => Effect.Effect<Published, GitHubError>
}

/**
 * The ADRs of a project: an agent edits them only after the `adr` skill ran in
 * its session, and ADR review judges a change to them against that skill.
 */
export class Adr extends Context.Service<Adr, AdrShape>()(
  'operator/modules/adr/Adr'
) {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([ReviewTarget.layer, Git.layer, GitHub.layer])
  )
  static readonly skill = 'adr'
  static readonly critic: AgentReport = {id: CRITIC, report: CriticReport}
  static readonly criticSession = criticSession
  static readonly redacted = redacted
  static readonly redactedReason = redactedReason
  static readonly conclude = conclude
  static readonly markdown = markdown
  static readonly summary = summary
  static readonly failsCheck = failsCheck
}

export type {
  CriticSessionInput,
  RedactedInput,
  RedactedReasonInput,
} from './critic.ts'
export {PublishNeedsCi} from './errors.ts'
export type {
  ChangesInput,
  DiffInput,
  GateInput,
  Live,
  LiveInput,
  PublishInput,
} from './make.ts'
export type {ConcludeInput, SummaryInput} from './outcome.ts'
export {
  AdrChange,
  AdrChanges,
  AdrCheck,
  AdrEntry,
  AdrFinding,
  CriticFinding,
  CriticReport,
  Outcome,
  Published,
  Severity,
} from './schemas.ts'
