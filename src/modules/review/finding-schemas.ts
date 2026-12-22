import {Schema} from 'effect'

import {Judged} from '../comment-sicko/main.ts'
import {NonEmpty, PositiveInt, Text} from './primitive-schemas.ts'

/**
 * A finding's fingerprint, which keys its thread across Rounds and the Review
 * Ledger's tables.
 */
export const FindingId = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{12}$/u)
).pipe(Schema.brand('Review.FindingId'))
export type FindingId = typeof FindingId.Type

export const Tier = Schema.Literals(['blocker', 'nice-to-have'])
export type Tier = typeof Tier.Type

/** The kinds of strong breach a blocker may carry. */
export const Escalation = Schema.Literals([
  'opinion',
  'principle',
  'adr',
  'architecture',
])
export type Escalation = typeof Escalation.Type

export const ReviewerId = Schema.Literals([
  'review-correctness',
  'review-frontend-quality',
  'review-architecture',
  'review-performance',
  'review-accessibility',
])
export type ReviewerId = typeof ReviewerId.Type

export const OptInReviewer = Schema.Literals(['comment-sicko'])
export type OptInReviewer = typeof OptInReviewer.Type

/**
 * Any Reviewer a code-review run may have: the five every run has, then each
 * one a Consumer Project opts into.
 */
export const RosterId = Schema.Literals([
  ...ReviewerId.literals,
  ...OptInReviewer.literals,
])
export type RosterId = typeof RosterId.Type

/**
 * Each Reviewer's closed category list, so the fingerprint and the Review
 * Ledger group findings the same way on every run.
 */
export const CATEGORIES = {
  'review-correctness': [
    'logic-bug',
    'edge-case',
    'intent-mismatch',
    'error-handling',
    'untested-risk',
    'unvalidated-input',
    'exposed-secret',
    'data-exposure',
    'auth-bypass',
  ],
  'review-frontend-quality': [
    'hook-misuse',
    'effect-misuse',
    'derived-state',
    'client-state',
    'loading-ui',
    'transition',
    'component-api',
    'composition',
    'design-system-bypass',
    'design-system-gap',
  ],
  'review-architecture': [
    'misplaced-code',
    'shallow-module',
    'adr-breach',
    'code-style-breach',
    'framework-rule',
    'validation-pattern',
    'custom-over-library',
    'thrown-error',
    'release',
  ],
  'review-performance': [
    'waterfall',
    'fetch-strategy',
    'asset-loading',
    'chunk-loading',
    'collection-work',
    're-render',
    'render-work',
  ],
  'review-accessibility': [
    'focus-management',
    'keyboard-gap',
    'aria-misuse',
    'missing-label',
    'missing-landmark',
    'non-semantic-html',
    'motion',
    'contrast',
  ],
} as const satisfies Record<ReviewerId, readonly [string, ...string[]]>

/**
 * The categories whose findings are never a blocker, whatever tier the Reviewer
 * wrote.
 */
export const NICE_TO_HAVE_ONLY: readonly string[] = ['design-system-gap']

const Fix = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('example'),
    language: Schema.String.check(Schema.isPattern(/^[\w+#-]*$/u)),
    code: NonEmpty,
  }),
  Schema.Struct({kind: Schema.Literal('prose'), text: NonEmpty}),
])

/** A snippet carries no body, because the poster builds it from git. */
const Visual = Schema.Union([
  Schema.Struct({kind: Schema.Literal('snippet')}),
  Schema.Struct({
    kind: Schema.Literals([
      'diff',
      'call-tree',
      'component-tree',
      'file-tree',
      'pseudocode',
      'mermaid',
    ]),
    body: NonEmpty,
  }),
])

const Reference = Schema.Struct({
  file: NonEmpty,
  line: PositiveInt,
  endLine: Schema.optionalKey(PositiveInt),
})

/** The kind of rule a finding cites, in the order of authority. */
export const SourceKind = Schema.Literals([
  'opinion',
  'skill',
  'adr',
  'code-style',
  'pattern',
  'best-practice',
])
export type SourceKind = typeof SourceKind.Type

const Source = Schema.Struct({
  kind: SourceKind,
  file: Schema.optionalKey(NonEmpty),
  heading: Schema.optionalKey(Text),
  line: Schema.optionalKey(PositiveInt),
  endLine: Schema.optionalKey(PositiveInt),
})

/** The fields a finding shares across Reviewers, beside its category. */
const FindingFields = {
  file: NonEmpty,
  line: PositiveInt,
  endLine: Schema.optionalKey(PositiveInt),
  tier: Tier,
  title: Text,
  problem: Text,
  fix: Schema.optionalKey(Fix),
  visual: Schema.optionalKey(Visual),
  reasoning: Schema.optionalKey(NonEmpty),
  references: Reference.pipe(Schema.Array, Schema.optionalKey),
  impact: Schema.optionalKey(Schema.Literals(['breaking', 'security'])),
  escalation: Schema.optionalKey(Escalation),
}

/** One finding a Reviewer reports, in one of its own categories. */
function findingIn<const C extends readonly [string, ...string[]]>(
  categories: C
) {
  return Schema.Struct({
    ...FindingFields,
    category: Schema.Literals(categories),
    source: Schema.optionalKey(Source),
  })
}

/**
 * Each Reviewer's finding Schema, so a category outside its scope fails the
 * decode.
 */
export const Findings = {
  'review-correctness': findingIn(CATEGORIES['review-correctness']),
  'review-frontend-quality': findingIn(CATEGORIES['review-frontend-quality']),
  'review-architecture': findingIn(CATEGORIES['review-architecture']),
  'review-performance': findingIn(CATEGORIES['review-performance']),
  'review-accessibility': findingIn(CATEGORIES['review-accessibility']),
} satisfies Record<ReviewerId, Schema.Top>

/** A finding of any Reviewer, in any category of the roster. */
export type Finding = (typeof Findings)[ReviewerId]['Type']

export const AdrVerdict = Schema.Literals(['holds', 'breach', 'not-applicable'])
export type AdrVerdict = typeof AdrVerdict.Type

/** What a Reviewer found when it checked one ADR that the plan named. */
export const AdrCheck = Schema.Struct({
  adr: NonEmpty,
  verdict: AdrVerdict,
  reason: Schema.optionalKey(Text),
})
export type AdrCheck = typeof AdrCheck.Type

/**
 * A Reviewer's judgment of one thread it raised in an earlier Round: accepted
 * resolves it, and a rejection keeps it open with the reply.
 */
export const ThreadVerdict = Schema.Struct({
  fingerprint: FindingId,
  accepted: Schema.Boolean,
  reply: Schema.optionalKey(Text),
})
export type ThreadVerdict = typeof ThreadVerdict.Type

function reportOf<F extends Schema.Top>(finding: F) {
  return Schema.Struct({
    findings: Schema.Array(finding),
    adrChecks: AdrCheck.pipe(Schema.Array, Schema.optionalKey),
    verdicts: ThreadVerdict.pipe(Schema.Array, Schema.optionalKey),
  })
}

/**
 * The input of each Reviewer's report tool, which OpenCode decodes, so an
 * off-scope category goes back to the model.
 */
export const Reports = {
  'review-correctness': reportOf(Findings['review-correctness']),
  'review-frontend-quality': reportOf(Findings['review-frontend-quality']),
  'review-architecture': reportOf(Findings['review-architecture']),
  'review-performance': reportOf(Findings['review-performance']),
  'review-accessibility': reportOf(Findings['review-accessibility']),
} satisfies Record<ReviewerId, Schema.Top>

/** The report of any Reviewer. */
export type Report = (typeof Reports)[ReviewerId]['Type']

/** A finding report as the Workflow keeps it, with any Reviewer's findings. */
export const FindingReport = Schema.Struct({
  findings: Schema.Array(Schema.Union(Object.values(Findings))),
  adrChecks: AdrCheck.pipe(Schema.Array, Schema.optionalKey),
  verdicts: ThreadVerdict.pipe(Schema.Array, Schema.optionalKey),
})
export type FindingReport = typeof FindingReport.Type

/**
 * What a Reviewer Step records: the five's findings, or Comment Sicko's own
 * report, whose keeps stay only in this record.
 */
export const ReviewerReport = Schema.Union([FindingReport, Judged])
export type ReviewerReport = typeof ReviewerReport.Type

/** A cited rule that the citation check found at the base. */
export const CheckedRule = Schema.Struct({
  kind: SourceKind,
  label: Schema.String,
  path: Schema.optionalKey(Schema.String),
})
export type CheckedRule = typeof CheckedRule.Type

/**
 * A finding after the anchor and citation checks: on a reviewed line, with the
 * code it anchors at the head, its fingerprint, and only a rule that checked.
 */
export const VerifiedFinding = Schema.Struct({
  ...FindingFields,
  reviewer: RosterId,
  category: Schema.String,
  fingerprint: FindingId,
  anchor: Schema.Array(Schema.String),
  rule: Schema.optionalKey(CheckedRule),
  moved: Schema.optionalKey(Schema.Literal(true)),
  suggestion: Schema.Array(Schema.String).pipe(Schema.optionalKey),
  comment: Schema.optionalKey(Schema.String),
})
export type VerifiedFinding = typeof VerifiedFinding.Type

/**
 * One Reviewer's report after the checks, with what they dropped, where
 * `skipped` counts the deletions Comment Sicko's Apply or comments-only check
 * left out.
 */
export const Verified = Schema.Struct({
  reviewer: RosterId,
  findings: Schema.Array(VerifiedFinding),
  outOfScope: Schema.Int,
  unanchored: Schema.Array(Schema.Struct({title: Text, file: NonEmpty})),
  adrChecks: Schema.Array(
    Schema.Struct({
      adr: NonEmpty,
      verdict: Schema.Union([AdrVerdict, Schema.Literal('missing')]),
      reason: Schema.optionalKey(Text),
    })
  ),
  verdicts: ThreadVerdict.pipe(Schema.Array, Schema.optionalKey),
  earlier: Schema.optionalKey(Schema.Int),
  skipped: Schema.optionalKey(Schema.Int),
})
export type Verified = typeof Verified.Type

/** A Reviewer whose Step gave no report, and why. */
export const IncompleteReviewer = Schema.Struct({
  reviewer: RosterId,
  reason: Schema.String,
})
export type IncompleteReviewer = typeof IncompleteReviewer.Type
