import {Schema} from 'effect'

import {Escalation, FindingId, Tier} from './finding-schemas.ts'
import {RefusalMarker, RoundMarker} from './marker-schemas.ts'

export const AnswerKind = Schema.Literals(['fixed', 'disputed', 'answered'])
export type AnswerKind = typeof AnswerKind.Type

/** The answer a reply gives to a blocker, with the reply's text around it. */
export const Answer = Schema.Struct({
  kind: AnswerKind,
  commit: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^[0-9a-f]{7,40}$/u))
  ),
  text: Schema.String,
})
export type Answer = typeof Answer.Type

/**
 * A finding thread the bot opened in an earlier Round, with the answer given
 * since the bot last replied, and whether the bot resolved it.
 */
export const RoundThread = Schema.Struct({
  thread: Schema.String,
  commentId: Schema.Int,
  url: Schema.String,
  reviewer: Schema.String,
  fingerprint: FindingId,
  tier: Tier,
  title: Schema.String,
  file: Schema.String,
  line: Schema.Int,
  resolved: Schema.Boolean,
  answer: Schema.optionalKey(Answer),
  escalation: Schema.optionalKey(Escalation),
  moved: Schema.optionalKey(Schema.Literal(true)),
  comment: Schema.optionalKey(Schema.String),
})
export type RoundThread = typeof RoundThread.Type

/** One earlier Round, as the bot's review holds it. */
export const EarlierRound = Schema.Struct({
  id: Schema.Int,
  state: Schema.String,
  marker: RoundMarker,
})
export type EarlierRound = typeof EarlierRound.Type

/**
 * What a pull request holds of its Rounds, from the bot's own markers only:
 * the earlier Rounds and refusals, the finding threads, the labels, and
 * whether the bot added `needs-human` last.
 */
export const PullState = Schema.Struct({
  rounds: Schema.Array(EarlierRound),
  refusals: Schema.Array(RefusalMarker),
  threads: Schema.Array(RoundThread),
  labels: Schema.Array(Schema.String),
  ownLabel: Schema.Boolean,
})
export type PullState = typeof PullState.Type
