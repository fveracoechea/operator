import {Schema} from 'effect'

import {FileRanges, Sha} from '../git/main.ts'
import {Checks} from '../github/main.ts'
import {Selection} from '../mutation-testing/main.ts'
import {
  OptInReviewer,
  ReviewerId,
  ReviewerReport,
  RosterId,
} from './finding-schemas.ts'
import {NonEmpty, PositiveInt} from './primitive-schemas.ts'
import {RoundThread} from './pull-state-schemas.ts'

/**
 * A skill's ID, its folder name, which the Reviewer loads from the base
 * worktree.
 */
export const SkillId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
)

/**
 * A Consumer Project's own guidance for one Reviewer, named as pointers that
 * the first message lists.
 */
export const Guidance = Schema.Struct({
  skills: SkillId.pipe(Schema.Array, Schema.optionalKey),
  docs: NonEmpty.pipe(Schema.Array, Schema.optionalKey),
})
export type Guidance = typeof Guidance.Type

/**
 * The paths an ADR covers and the Reviewers that check it when a change touches
 * one.
 */
export const AdrMapping = Schema.Struct({
  paths: Schema.Array(NonEmpty).check(Schema.isMinLength(1)),
  reviewers: Schema.Array(ReviewerId).check(Schema.isMinLength(1)),
})
export type AdrMapping = typeof AdrMapping.Type

/** A Consumer Project's `.github/agent-review.json`, read at the base commit. */
export const Settings = Schema.Struct({
  'project-context': Schema.optionalKey(Schema.String),
  'accessibility-project-context': Schema.optionalKey(Schema.String),
  'mutation-testing': Schema.optionalKey(Schema.Boolean),
  'mutation-selection': Schema.optionalKey(Selection),
  'mutation-enforcement': Schema.optionalKey(
    Schema.Literals(['strict', 'advisory'])
  ),
  'mutation-install': Schema.optionalKey(NonEmpty),
  'mutation-time-limit': Schema.optionalKey(PositiveInt),
  'quality-checks': NonEmpty.pipe(Schema.Array, Schema.optionalKey),
  'wait-for-checks': Schema.optionalKey(Schema.Boolean),
  gate: Schema.optionalKey(Schema.Struct({commands: Schema.Array(NonEmpty)})),
  'review-correctness': Schema.optionalKey(Guidance),
  'review-frontend-quality': Schema.optionalKey(Guidance),
  'review-architecture': Schema.optionalKey(Guidance),
  'review-performance': Schema.optionalKey(Guidance),
  'review-accessibility': Schema.optionalKey(Guidance),
  adrs: Schema.optionalKey(Schema.Record(Schema.String, AdrMapping)),
  reviewers: OptInReviewer.pipe(Schema.Array, Schema.optionalKey),
  vendored: NonEmpty.pipe(Schema.Array, Schema.optionalKey),
})
export type Settings = typeof Settings.Type

/**
 * The settings a frozen CI input names, which are all a CI caller may set, so
 * no input overrides the gate, the ADRs or a Reviewer's guidance.
 */
export const CiSettings = Schema.Struct({
  'project-context': Settings.fields['project-context'],
  'accessibility-project-context':
    Settings.fields['accessibility-project-context'],
  'mutation-testing': Settings.fields['mutation-testing'],
  'mutation-install': Settings.fields['mutation-install'],
  'mutation-time-limit': Settings.fields['mutation-time-limit'],
  'quality-checks': Settings.fields['quality-checks'],
  'wait-for-checks': Settings.fields['wait-for-checks'],
})

/**
 * The gate's result: on a working tree, no `gate.commands` to run, or every
 * command passed; on a pull request, the head commit's checks passed, or
 * `wait-for-checks` is off.
 */
export const Gate = Schema.TaggedUnion({
  NotConfigured: {},
  Passed: {commands: Schema.Array(Schema.String)},
  ChecksPassed: {checks: Schema.Array(Schema.String)},
  Skipped: {},
})
export type Gate = typeof Gate.Type

/** What the wait for the head commit's checks decided when they did not pass. */
export const ChecksNotPassedVerdict = Schema.Union([
  Checks.cases.Failed,
  Checks.cases.Missing,
  Checks.cases.TimedOut,
])
export type ChecksNotPassedVerdict = typeof ChecksNotPassedVerdict.Type

export const GateFailureFields = {
  command: Schema.String,
  commandIndex: Schema.optionalKey(PositiveInt),
  exitCode: Schema.Int,
  output: Schema.String,
  cwd: Schema.optionalKey(Schema.String),
  head: Schema.optionalKey(Sha),
  base: Schema.optionalKey(Sha),
  detail: Schema.optionalKey(Schema.String),
  started: Schema.optionalKey(Schema.Boolean),
  timedOut: Schema.optionalKey(Schema.String),
  truncated: Schema.optionalKey(Schema.Boolean),
}

/** Why a code-review run stopped before any Reviewer ran. */
export const StopReason = Schema.TaggedUnion({
  NoGateCommands: {},
  GateFailed: {
    ...GateFailureFields,
    diagnostics: Schema.optionalKey(Schema.String),
    diagnosticsUnavailable: Schema.optionalKey(Schema.Boolean),
  },
  ChecksNotPassed: {checks: ChecksNotPassedVerdict},
  NoChanges: {base: Schema.String},
  RoundLimit: {round: PositiveInt},
})
export type StopReason = typeof StopReason.Type

/**
 * What a Reviewer reads in a Round: its first full review, the lines changed
 * since the commit it last read, or every line once a force push removed it.
 */
export const RoundWork = Schema.TaggedUnion({
  Full: {},
  Since: {since: Sha},
  Whole: {since: Sha},
})
export type RoundWork = typeof RoundWork.Type

/**
 * What one Reviewer loads beyond its agent file, as pointers into the base
 * worktree, never their content, and in a Round its work, its lines and the
 * threads it judges.
 */
export const ReviewerPlan = Schema.Struct({
  reviewer: RosterId,
  skills: Schema.Array(SkillId),
  docs: Schema.Array(Schema.String),
  adrs: Schema.Array(Schema.String),
  context: Schema.optionalKey(Schema.String),
  work: Schema.optionalKey(RoundWork),
  lines: FileRanges.pipe(Schema.Array, Schema.optionalKey),
  threads: RoundThread.pipe(Schema.Array, Schema.optionalKey),
})
export type ReviewerPlan = typeof ReviewerPlan.Type

/** One Reviewer of a run, whose Step runs while it is `Pending`. */
export const ReviewerState = Schema.TaggedUnion({
  Pending: {plan: ReviewerPlan},
  Reported: {plan: ReviewerPlan, report: ReviewerReport},
  Incomplete: {plan: ReviewerPlan, reason: Schema.String},
})
export type ReviewerState = typeof ReviewerState.Type

/** A change that needs a person whatever the Reviewers find. */
export const Trigger = Schema.Struct({
  path: Schema.String,
  reason: Schema.String,
})
export type Trigger = typeof Trigger.Type

/**
 * A Round's number, the fixed triggers of its change, and the Reviewers left
 * out because they have no line to read and no thread to judge.
 */
export const RoundPlan = Schema.Struct({
  round: PositiveInt,
  triggers: Schema.Array(Trigger),
  skipped: Schema.Array(RosterId),
  mutationSince: Schema.optionalKey(Sha),
})
export type RoundPlan = typeof RoundPlan.Type

/** The lines every Reviewer reviews, and each Reviewer's guidance. */
export const Plan = Schema.Struct({
  files: Schema.Array(FileRanges),
  reviewers: Schema.Array(ReviewerPlan),
  round: Schema.optionalKey(RoundPlan),
})
export type Plan = typeof Plan.Type
