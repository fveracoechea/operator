import type {Sha} from '../git/main.ts'
import type {RoundFacts} from './machine.ts'
import type {Merged} from './new-findings.ts'
import type {
  IncompleteReviewer,
  LiveRound,
  Mutation,
  ReviewComment,
  RoundContext,
  RoundOutcome,
  RoundPlan,
  RoundThread,
  ThreadReply,
  Verified,
} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Markdown} from '../../lib/markdown.ts'
import {listedAuthor} from './approval.ts'
import {commentOf, reviewerName} from './conclude.ts'
import {decide, RoundEvent, roundStateOf, threadKey} from './machine.ts'
import {
  findingMarker,
  readRefusalMarker,
  refusalMarker,
  REPLY_MARKER,
  roundMarker,
} from './markers.ts'
import {mutationFacts} from './mutation-policy.ts'
import {newFindings} from './new-findings.ts'
import {isOptIn} from './roster.ts'
import {roundBody} from './round-body.ts'
import {RosterId} from './schemas.ts'

const NEW_ROUND =
  ' Push a commit, or convert the pull request to draft and mark it ready, to start a new Round.'

export interface ConcludeRoundInput {
  readonly round: RoundPlan
  readonly verified: readonly Verified[]
  readonly incomplete: readonly IncompleteReviewer[]
  readonly head: Sha
  readonly live: LiveRound
  readonly context: RoundContext
  readonly mutation?: Mutation
}

interface ThreadsInput {
  readonly threads: readonly RoundThread[]
  readonly verified: readonly Verified[]
}

interface Judged {
  readonly replies: readonly ThreadReply[]
  readonly resolve: readonly string[]
  readonly open: readonly RoundThread[]
}

interface ReplyInput {
  readonly commentId: number
  readonly lead: string
  readonly text: string | undefined
}

function reply(input: ReplyInput) {
  const {commentId, lead, text} = input
  return {
    commentId,
    body: `${lead}${text === undefined ? '' : ` ${Markdown.plain(text)}`}\n\n${REPLY_MARKER}`,
  }
}

/**
 * A verdict that accepts resolves its thread and acknowledges a dispute or an
 * answer, one that rejects explains and keeps it open, and a thread with no
 * verdict stays open with no reply.
 */
function judgeThreads(input: ThreadsInput): Judged {
  const {threads, verified} = input
  const replies: ThreadReply[] = []
  const resolve: string[] = []
  const open: RoundThread[] = []
  for (const thread of threads.filter(({resolved}) => !resolved)) {
    const verdict = verified
      .find(({reviewer}) => reviewer === thread.reviewer)
      ?.verdicts?.find(({fingerprint}) => fingerprint === thread.fingerprint)
    if (verdict?.accepted === true) {
      resolve.push(thread.thread)
      if (thread.answer !== undefined && thread.answer.kind !== 'fixed')
        replies.push(
          reply({
            commentId: thread.commentId,
            lead: `The ${thread.answer.kind === 'disputed' ? 'dispute' : 'answer'} holds.`,
            text: verdict.reply,
          })
        )
      continue
    }
    if (verdict !== undefined)
      replies.push(
        reply({
          commentId: thread.commentId,
          lead: `The ${thread.tier === 'blocker' ? 'blocker' : 'finding'} stays open.`,
          text: verdict.reply,
        })
      )
    open.push(thread)
  }
  return {replies, resolve, open}
}

type Status = 'passed' | 'findings' | 'failed'

interface StatusInput {
  readonly reviewer: RosterId
  readonly verified: readonly Verified[]
  readonly incomplete: readonly IncompleteReviewer[]
  readonly open: readonly RoundThread[]
}

/**
 * A Reviewer that gave no report failed, so the next Round reads again from
 * the last commit it completed, and one passed with no finding and no open
 * thread of its own.
 */
function statusOf(input: StatusInput): Status {
  const {reviewer, verified, incomplete, open} = input
  if (incomplete.some(({reviewer: id}) => id === reviewer)) return 'failed'
  const report = verified.find(({reviewer: id}) => id === reviewer)
  if (report === undefined) return 'failed'
  const clean =
    report.findings.length === 0 &&
    !open.some(({reviewer: id}) => id === reviewer)
  return clean ? 'passed' : 'findings'
}

interface MarkedInput {
  readonly finding: Merged
}

const marked = Effect.fnUntraced(function* (input: MarkedInput) {
  const {finding} = input
  const comment: ReviewComment = commentOf(finding)
  const marker = yield* findingMarker({
    reviewer: finding.reviewer,
    fingerprint: finding.fingerprint,
    tier: finding.tier,
    title: finding.title,
    category: finding.category,
    ...(finding.rule === undefined ? {} : {rule: finding.rule}),
    ...(finding.escalation === undefined
      ? {}
      : {escalation: finding.escalation}),
    ...(finding.moved === undefined ? {} : {moved: finding.moved}),
    ...(finding.comment === undefined ? {} : {comment: finding.comment}),
  })
  const also =
    finding.alsoBy.length === 0
      ? ''
      : `\n\nAlso found by ${finding.alsoBy.map(reviewer => reviewerName(reviewer)).join(', ')}.`
  return {...comment, body: `${comment.body}${also}\n\n${marker}`}
})

interface RefusalInput {
  readonly head: Sha
  readonly message: string
  readonly refusals: LiveRound['state']['refusals']
}

const refusal = Effect.fnUntraced(function* (input: RefusalInput) {
  const {head, message} = input
  const marker = yield* refusalMarker({commit: head, message})
  const mine = readRefusalMarker(marker)
  const posted = input.refusals.some(
    found =>
      Option.isSome(mine) &&
      found.commit === head &&
      found.digest === mine.value.digest
  )
  if (posted) return {_tag: 'AlreadyPosted'} satisfies RoundOutcome
  return {
    _tag: 'Refusal',
    message,
    body: ['## ⚠️ Agent review', '', message, '', marker].join('\n'),
  } satisfies RoundOutcome
})

/**
 * Concludes a Round on the publish's live read: the threads its Reviewers
 * judged, the findings no thread holds, and what the Round machine decides,
 * or a refusal with no Round marker when none of the five Reviewers completed
 * or a later Round overtook this one, where opt-in Reviewers never block.
 */
export const concludeRound = Effect.fn('Review.concludeRound')(function* (
  input: ConcludeRoundInput
) {
  const {round: planned, verified, incomplete, head, live, context} = input
  const {mutation} = input
  const mutated = mutationFacts(mutation)
  const {state} = live
  const posted = state.rounds.find(({marker}) => marker.run === context.run)
  if (posted !== undefined)
    return {
      _tag: 'AlreadyPosted',
      round: posted.marker.round,
    } satisfies RoundOutcome
  const latest = Math.max(0, ...state.rounds.map(({marker}) => marker.round))
  if (latest >= planned.round)
    return yield* refusal({
      head,
      refusals: state.refusals,
      message: `This Round was planned as Round ${planned.round}, but Round ${latest} was posted after the plan ran, so the Reviewers judged the wrong threads.${NEW_ROUND}`,
    })
  const failed = incomplete.filter(({reviewer}) => !isOptIn(reviewer))
  if (!verified.some(({reviewer}) => !isOptIn(reviewer)) && failed.length > 0)
    return yield* refusal({
      head,
      refusals: state.refusals,
      message: `No Reviewer completed its review, so this is not a Round and takes no Round number.${NEW_ROUND}`,
    })

  const {threads} = state
  const {replies, resolve, open} = judgeThreads({threads, verified})
  const found = newFindings({threads, verified})
  const carried = open.filter(({tier}) => tier === 'blocker')
  const judged = new Set(
    verified.flatMap(({reviewer, verdicts}) =>
      (verdicts ?? []).map(({fingerprint}) =>
        threadKey({reviewer, fingerprint})
      )
    )
  )
  const moved = live.head === head ? undefined : live.head
  const facts: RoundFacts = {
    round: planned.round,
    triggers: live.triggers ?? planned.triggers,
    carried,
    standing: new Set(
      verified.flatMap(({reviewer, verdicts}) =>
        (verdicts ?? []).flatMap(({fingerprint, accepted}) =>
          accepted ? [] : [threadKey({reviewer, fingerprint})]
        )
      )
    ),
    openBlockers: found.blockers.length + carried.length,
    survivors: mutated.blockingSurvivors,
    failed: failed.length,
    mutationIncomplete: mutated.incompleteShards > 0,
    ownLabel: state.ownLabel,
    moved: moved !== undefined,
    approval: context.approval,
    listed: context.approval && listedAuthor(live.author),
  }
  const decision = yield* Effect.fromResult(
    decide({state: roundStateOf(state), event: RoundEvent.Post({facts})})
  )
  const post = decision.effects.find(effect => effect._tag === 'Post')
  if (post?._tag !== 'Post')
    return yield* Effect.die(new Error('A Round post decides no review.'))
  const {skipped} = planned
  const ran = new Set(
    [...verified, ...incomplete].map(({reviewer}) => reviewer)
  )
  const marker = {
    round: planned.round,
    commit: head,
    reviewers: Object.fromEntries(
      RosterId.literals
        .filter(id => (isOptIn(id) ? ran.has(id) : !skipped.includes(id)))
        .map(id => [id, statusOf({reviewer: id, verified, incomplete, open})])
    ),
    openBlockers: facts.openBlockers,
    run: context.run,
    ...mutated.marker,
  }
  const comments = yield* Effect.forEach(
    [...found.blockers, ...found.nice, ...found.gaps, ...found.comments],
    finding => marked({finding}),
    {concurrency: 'unbounded'}
  )
  const body = roundBody({
    round: planned.round,
    head,
    verdict: post.verdict,
    effects: decision.effects,
    stopped: decision.to._tag === 'Stopped',
    team: context.team,
    moved,
    found,
    carried,
    unjudged: carried.filter(thread => !judged.has(threadKey(thread))).length,
    verified,
    incomplete,
    skipped,
    escalations: post.escalations,
    survivors: facts.survivors,
    mutation,
    marker: yield* roundMarker(marker),
  })
  return {
    _tag: 'Review',
    review: {
      round: planned.round,
      event: post.event,
      verdict: post.verdict,
      body,
      comments,
      replies,
      resolve,
      labels: decision.effects.flatMap(effect =>
        effect._tag === 'Label' ? [effect.label] : []
      ),
      unlabel: decision.effects.flatMap(effect =>
        effect._tag === 'Unlabel' ? [effect.label] : []
      ),
      requestReview: decision.effects.some(
        ({_tag}) => _tag === 'RequestReview'
      ),
      dismiss: decision.effects.some(({_tag}) => _tag === 'Dismiss')
        ? state.rounds
            .filter(({state: review}) => review === 'CHANGES_REQUESTED')
            .map(({id}) => id)
        : [],
      marker,
      incomplete,
    },
  } satisfies RoundOutcome
})
