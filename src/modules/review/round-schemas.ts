import {Schema} from 'effect'

import {Sha} from '../git/main.ts'
import {ReviewComment, ReviewEvent} from './draft-schemas.ts'
import {Escalation, IncompleteReviewer} from './finding-schemas.ts'
import {RoundMarker} from './marker-schemas.ts'
import {Trigger} from './plan-schemas.ts'
import {NonEmpty, PositiveInt} from './primitive-schemas.ts'
import {PullState} from './pull-state-schemas.ts'

/**
 * What the publish reads live before it concludes a Round: the pull request's
 * Round state, its head now, its author, and the fixed triggers of its change
 * when the publish's own checkout can tell them.
 */
export const LiveRound = Schema.Struct({
  state: PullState,
  head: Sha,
  author: Schema.String,
  triggers: Trigger.pipe(Schema.Array, Schema.optionalKey),
})
export type LiveRound = typeof LiveRound.Type

/**
 * What a CI caller tells a Round: the GitHub run its markers name, the bot's
 * login, whether the bot may approve, and the `org/slug` of the team it asks.
 */
export const RoundContext = Schema.Struct({
  run: PositiveInt,
  bot: NonEmpty,
  approval: Schema.Boolean,
  attempt: Schema.optionalKey(PositiveInt),
  team: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^[\w.-]+\/[\w.-]+$/u))
  ),
})
export type RoundContext = typeof RoundContext.Type

/** The state of a pull request under review, as its Rounds and labels give it. */
export const RoundState = Schema.TaggedUnion({
  None: {},
  Changes: {},
  Approved: {},
  Comment: {},
  Person: {},
  Stopped: {},
})
export type RoundState = typeof RoundState.Type

/** Why a Round with no open blocker and no person to ask does not approve. */
export const Hold = Schema.Literals([
  'failed',
  'mutation',
  'labelled',
  'moved',
  'approval',
  'author',
])
export type Hold = typeof Hold.Type

/** What a Round does, as its review body names it. */
export const RoundVerdict = Schema.TaggedUnion({
  Person: {},
  Changes: {},
  Approved: {},
  Comment: {hold: Hold},
})
export type RoundVerdict = typeof RoundVerdict.Type

/** Why a Round asks a person: a fixed trigger, or a strong breach that stands. */
export const Escalated = Schema.TaggedUnion({
  Triggered: {path: Schema.String, reason: Schema.String},
  Breach: {title: Schema.String, url: Schema.String, escalation: Escalation},
})
export type Escalated = typeof Escalated.Type

/** A reply the bot posts in a thread, by the thread's first comment. */
export const ThreadReply = Schema.Struct({
  commentId: Schema.Int,
  body: Schema.String,
})
export type ThreadReply = typeof ThreadReply.Type

/**
 * What a Round posts as the bot: one review with its markers, and the replies,
 * resolutions, labels, review request and dismissals around it.
 */
export const RoundReview = Schema.Struct({
  round: PositiveInt,
  event: ReviewEvent,
  verdict: RoundVerdict,
  body: Schema.String,
  comments: Schema.Array(ReviewComment),
  replies: Schema.Array(ThreadReply),
  resolve: Schema.Array(Schema.String),
  labels: Schema.Array(Schema.String),
  unlabel: Schema.Array(Schema.String),
  requestReview: Schema.Boolean,
  dismiss: Schema.Array(Schema.Int),
  marker: RoundMarker,
  incomplete: Schema.Array(IncompleteReviewer),
})
export type RoundReview = typeof RoundReview.Type

/**
 * A Round's conclusion: the review to post, a refusal with no Round marker, or
 * nothing when this run's Round is already on the pull request.
 */
export const RoundOutcome = Schema.TaggedUnion({
  Review: {review: RoundReview},
  Refusal: {message: Schema.String, body: Schema.String},
  AlreadyPosted: {round: Schema.optionalKey(PositiveInt)},
})
export type RoundOutcome = typeof RoundOutcome.Type

/**
 * What the bot's publish wrote: the Round's review with the writes that
 * failed, a refusal, or nothing because it was already on the pull request.
 */
export const RoundPublished = Schema.TaggedUnion({
  Posted: {
    round: PositiveInt,
    event: ReviewEvent,
    url: Schema.String,
    comments: Schema.Int,
    replies: Schema.Int,
    resolved: Schema.Int,
    incomplete: Schema.Int,
    failures: Schema.Array(Schema.String),
  },
  Refused: {message: Schema.String},
  AlreadyPosted: {round: Schema.optionalKey(PositiveInt)},
})
export type RoundPublished = typeof RoundPublished.Type
