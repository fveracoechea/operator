import {Schema} from 'effect'

import {FindingId, RosterId, Tier} from './finding-schemas.ts'

export const ReviewEvent = Schema.Literals([
  'APPROVE',
  'REQUEST_CHANGES',
  'COMMENT',
])
export type ReviewEvent = typeof ReviewEvent.Type

/** One inline comment of a Review, on the head's lines `startLine` to `line`. */
export const ReviewComment = Schema.Struct({
  path: Schema.String,
  line: Schema.Int,
  startLine: Schema.optionalKey(Schema.Int),
  title: Schema.String,
  body: Schema.String,
  fingerprint: FindingId,
  reviewer: RosterId,
  tier: Tier,
})
export type ReviewComment = typeof ReviewComment.Type

/**
 * What a run concludes before anyone approves it: the event, the body and the
 * inline comments, with the body's notes that no comment carries and the
 * counts an approved event still follows: mutation testing's, and the opt-in
 * Reviewers that did not complete, which never hold the event.
 */
export const ReviewDraft = Schema.Struct({
  event: ReviewEvent,
  completed: Schema.Int,
  planned: Schema.Int,
  optInIncomplete: Schema.optionalKey(Schema.Int),
  survivors: Schema.Int,
  advisory: Schema.optionalKey(Schema.Boolean),
  incompleteShards: Schema.Int,
  notes: Schema.String,
  body: Schema.String,
  comments: Schema.Array(ReviewComment),
})
export type ReviewDraft = typeof ReviewDraft.Type

/** New text for one finding's comment. */
export const Edit = Schema.Struct({id: FindingId, body: Schema.String})
export type Edit = typeof Edit.Type

/**
 * What a developer approves of a draft: the findings to keep, by id, new text
 * for some of them, and the event when it is not the default.
 */
export const Decision = Schema.Struct({
  keep: Schema.Array(FindingId),
  edits: Edit.pipe(Schema.Array, Schema.optionalKey),
  event: Schema.optionalKey(ReviewEvent),
})
export type Decision = typeof Decision.Type

/** The Review a developer approved, ready to post. */
export const ApprovedReview = Schema.Struct({
  event: ReviewEvent,
  body: Schema.String,
  comments: Schema.Array(ReviewComment),
})
export type ApprovedReview = typeof ApprovedReview.Type

/**
 * The Review a run posted: where it is, the event GitHub took, the event the
 * developer approved, and whether the own pull request rule changed it.
 */
export const Published = Schema.Struct({
  url: Schema.String,
  event: ReviewEvent,
  intended: ReviewEvent,
  comments: Schema.Int,
  ownPullRequest: Schema.Boolean,
})
export type Published = typeof Published.Type

/**
 * How a run that reached a draft on a pull request gets its approval: it
 * awaits a later `--continue`, asks in the terminal, or takes a decision given
 * for it, as `publish_review` gives one.
 */
export const Approver = Schema.TaggedUnion({
  Await: {},
  Prompt: {},
  Decided: {decision: Decision},
})
export type Approver = typeof Approver.Type
