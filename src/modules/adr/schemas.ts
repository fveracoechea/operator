import {Schema} from 'effect'

import {Sha} from '../git/main.ts'

export const Severity = Schema.Literals(['blocking', 'note']).annotate({
  description:
    'blocking when the text breaks a rule of the adr skill, note when it is a judgment call the author may reasonably reject.',
})
export type Severity = typeof Severity.Type

/** The checks the adr-critic judges, each a section of the `adr` skill. */
export const CriticCheck = Schema.Literals([
  'is-an-adr',
  'operation',
  'house-shape',
  'rename-test',
]).annotate({
  description:
    'is-an-adr is section 1, operation section 2, house-shape section 3 and rename-test section 5 of the adr skill.',
})

/**
 * Every check a finding can break: the adr-critic's, and the two the
 * numbering Verification Step runs in code.
 */
export const AdrCheck = Schema.Literals([
  ...CriticCheck.literals,
  'numbering',
  'regular-file',
])
export type AdrCheck = typeof AdrCheck.Type

const Quote = Schema.String.annotate({
  description: 'The offending text, quoted exactly as the ADR holds it.',
})

const Requires = Schema.String.annotate({
  description: 'What the adr skill requires instead, in one or two sentences.',
})

const AdrPath = Schema.String.annotate({
  description: 'The changed file, as the changed-files list names it.',
})

export const CriticFinding = Schema.Struct({
  severity: Severity,
  check: CriticCheck,
  quote: Quote,
  requires: Requires,
})
export type CriticFinding = typeof CriticFinding.Type

/** The adr-critic's report: one entry per changed ADR, with its findings. */
export const CriticReport = Schema.Struct({
  adrs: Schema.Array(
    Schema.Struct({path: AdrPath, findings: Schema.Array(CriticFinding)})
  ),
})
export type CriticReport = typeof CriticReport.Type

export const AdrFinding = Schema.Struct({
  severity: Severity,
  check: AdrCheck,
  quote: Schema.String,
  requires: Schema.String,
})
export type AdrFinding = typeof AdrFinding.Type

/** The findings on one changed ADR, or on `docs/adr` as a whole. */
export const AdrEntry = Schema.Struct({
  path: Schema.String,
  findings: Schema.Array(AdrFinding),
})
export type AdrEntry = typeof AdrEntry.Type

export const AdrChange = Schema.Struct({
  status: Schema.Literals(['added', 'modified', 'deleted']),
  path: Schema.String,
})
export type AdrChange = typeof AdrChange.Type

/**
 * What a pull request or a working tree changed under `docs/adr`, from its
 * merge-base `base` to the reviewed commit `head`, with the patch.
 */
export const AdrChanges = Schema.Struct({
  head: Sha,
  base: Sha,
  changes: Schema.Array(AdrChange),
  diff: Schema.String,
})
export type AdrChanges = typeof AdrChanges.Type

/**
 * How one ADR review ended: nothing under `docs/adr` changed, the caller
 * skipped it, it could not judge, or its findings pass or fail it.
 */
export const Outcome = Schema.TaggedUnion({
  NoChanges: {},
  Skipped: {reason: Schema.String},
  NotRun: {reason: Schema.String},
  Pass: {adrs: Schema.Array(AdrEntry)},
  Fail: {adrs: Schema.Array(AdrEntry)},
})
export type Outcome = typeof Outcome.Type

/** What Publish did to the pull request's summary comment. */
export const Published = Schema.Literals([
  'created',
  'updated',
  'unchanged',
  'none',
])
export type Published = typeof Published.Type
