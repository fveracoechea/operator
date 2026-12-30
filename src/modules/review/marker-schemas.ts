import {Effect, Schema} from 'effect'

import {Sha} from '../git/main.ts'
import {Selection} from '../mutation-testing/main.ts'
import {Escalation, FindingId, Tier} from './finding-schemas.ts'
import {PositiveInt} from './primitive-schemas.ts'

/**
 * A value a marker posted before it held this field decodes without it, as
 * today's poster read it.
 */
function dropInvalid<S extends Schema.Top>(schema: S) {
  return Schema.optionalKey(
    schema.pipe(Schema.catchDecoding(() => Effect.succeedNone))
  )
}

export const ReviewerStatus = Schema.Literals(['passed', 'findings', 'failed'])
export type ReviewerStatus = typeof ReviewerStatus.Type

export const MutationStatus = Schema.Literals(['passed', 'survivors', 'failed'])
export type MutationStatus = typeof MutationStatus.Type

/**
 * The state of one Round, in its review body, which ignores the `bundles` that
 * today's poster still writes.
 */
export const RoundMarker = Schema.Struct({
  round: PositiveInt,
  commit: Sha,
  reviewers: Schema.Record(Schema.String, ReviewerStatus),
  openBlockers: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  run: Schema.optionalKey(PositiveInt),
  mutation: dropInvalid(MutationStatus),
  mutationSelection: dropInvalid(Selection),
})
export type RoundMarker = typeof RoundMarker.Type

/**
 * The rule a posted finding cites:
 * today's poster linked it by `url`, and a Round names its file at the base by
 * `path`.
 */
export const MarkerRule = Schema.Struct({
  kind: Schema.String,
  label: Schema.String,
  url: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
})
export type MarkerRule = typeof MarkerRule.Type

/**
 * The end of each finding comment, where `moved` means the poster moved a
 * blocker off the line its Reviewer cited.
 */
export const FindingMarker = Schema.Struct({
  reviewer: Schema.String,
  fingerprint: FindingId,
  tier: Tier,
  title: Schema.String,
  category: dropInvalid(Schema.String),
  rule: dropInvalid(MarkerRule),
  escalation: dropInvalid(Escalation),
  moved: dropInvalid(Schema.Literal(true)),
  comment: dropInvalid(Schema.String),
})
export type FindingMarker = typeof FindingMarker.Type

/**
 * A refused Round's head and a digest of its message, so a re-run on the same
 * head posts the refusal once.
 */
export const RefusalMarker = Schema.Struct({
  commit: Sha,
  digest: Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}$/u)),
})
export type RefusalMarker = typeof RefusalMarker.Type
