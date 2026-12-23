import type {Sha} from '../git/main.ts'
import type {Conversation, ReviewThread, ThreadComment} from '../github/main.ts'
import type {Answer, LiveRound, PullState, RoundThread} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {NEEDS_HUMAN} from './machine.ts'
import {
  readAnswer,
  readFindingMarker,
  readRefusalMarker,
  readRoundMarker,
} from './markers.ts'
import {triggersOf} from './round.ts'

export interface ReadPullStateInput {
  readonly cwd: string
  readonly number: number
  readonly bot: string
}

interface PullStateOfInput {
  readonly conversation: Conversation
  readonly bot: string
}

const BOT_SUFFIX = /\[bot\]$/u

interface ResolvedByInput {
  readonly login: string
  readonly bot: string
}

/** GraphQL names who resolved a thread with no `[bot]`, which the settings add. */
function resolvedByBot(input: ResolvedByInput) {
  const {login, bot} = input
  return login === bot || login === bot.replace(BOT_SUFFIX, '')
}

interface AnswerInput {
  readonly replies: readonly ThreadComment[]
  readonly bot: string
}

/**
 * The latest answer since the bot last replied, so an answer a Round already
 * judged is not judged again, where a reply with no answer marker is an answer
 * in prose.
 */
function answerOf(input: AnswerInput) {
  const {replies, bot} = input
  let answer: Answer | undefined
  for (const reply of replies) {
    const text = reply.body.trim()
    if (reply.author === bot) answer = undefined
    else if (text !== '')
      answer = Option.getOrElse(readAnswer(text), () => ({
        kind: 'answered' as const,
        text,
      }))
  }
  return answer
}

interface ThreadInput {
  readonly thread: ReviewThread
  readonly bot: string
}

/** A thread someone other than the bot resolved stays open for its Reviewer. */
function roundThread(input: ThreadInput): readonly RoundThread[] {
  const {thread, bot} = input
  const [first, ...replies] = thread.comments
  if (first === undefined || first.author !== bot) return []
  const marker = readFindingMarker(first.body.trimEnd())
  if (Option.isNone(marker)) return []
  const {reviewer, fingerprint, tier, title, escalation, moved, comment} =
    marker.value
  const answer = answerOf({replies, bot})
  return [
    {
      thread: thread.id,
      commentId: first.id,
      url: first.url,
      reviewer,
      fingerprint,
      tier,
      title,
      file: thread.path,
      line: thread.line,
      resolved:
        thread.resolved &&
        thread.resolvedBy !== undefined &&
        resolvedByBot({login: thread.resolvedBy, bot}),
      ...(answer === undefined ? {} : {answer}),
      ...(escalation === undefined ? {} : {escalation}),
      ...(moved === undefined ? {} : {moved}),
      ...(comment === undefined ? {} : {comment}),
    },
  ]
}

/**
 * What the pull request holds of its Rounds, where only the bot's own markers
 * count, so a marker someone else writes cannot change a Round.
 */
function pullStateOf(input: PullStateOfInput): PullState {
  const {conversation, bot} = input
  const ours = conversation.reviews.filter(({author}) => author === bot)
  const labeller = conversation.labelEvents.findLast(
    ({label}) => label === NEEDS_HUMAN
  )?.actor
  return {
    rounds: ours.flatMap(({id, state, body}) =>
      Option.match(readRoundMarker(body.trimEnd()), {
        onNone: () => [],
        onSome: marker => [{id, state, marker}],
      })
    ),
    refusals: ours.flatMap(({body}) =>
      Option.toArray(readRefusalMarker(body.trimEnd()))
    ),
    threads: conversation.threads.flatMap(thread => roundThread({thread, bot})),
    labels: conversation.labels,
    ownLabel:
      conversation.labels.includes(NEEDS_HUMAN) &&
      labeller !== undefined &&
      labeller === bot,
  }
}

interface LiveTriggersInput {
  readonly cwd: string
  readonly baseBranch: string
  readonly head: Sha
}

/**
 * The fixed triggers on the publish's own diff, so a plan record cannot leave
 * one out, or nothing when this checkout has no base branch or no head to
 * diff, which leaves the planned ones.
 */
const liveTriggers = Effect.fnUntraced(
  function* (input: LiveTriggersInput) {
    const {cwd, baseBranch, head} = input
    const git = yield* Git
    const tip = yield* git.resolve({
      cwd,
      rev: `refs/remotes/origin/${baseBranch}`,
    })
    const known = yield* git.resolve({cwd, rev: head})
    if (Option.isNone(tip) || Option.isNone(known)) return undefined
    const base = yield* git.mergeBase({cwd, head, base: tip.value})
    if (Option.isNone(base)) return undefined
    return yield* triggersOf({cwd, base: base.value, head})
  },
  Effect.catchTag('Git.GitFailed', () => Effect.undefined)
)

/**
 * What the publish reads live, never from a record: the Round state, the head
 * the pull request is at now, its author, and the fixed triggers of its change.
 */
export const readLiveRound = Effect.fn('Review.readLiveRound')(function* (
  input: ReadPullStateInput
) {
  const {cwd, number, bot} = input
  const github = yield* GitHub
  const [conversation, pull] = yield* Effect.all(
    [
      github.conversation({cwd, number, bot}),
      github.pullRequest({cwd, number}),
    ],
    {concurrency: 'unbounded'}
  )
  const triggers = yield* liveTriggers({
    cwd,
    baseBranch: pull.baseBranch,
    head: pull.headSha,
  })
  return {
    state: pullStateOf({conversation, bot}),
    head: pull.headSha,
    author: pull.author,
    ...(triggers === undefined ? {} : {triggers}),
  } satisfies LiveRound
})

/** The ReadPullState Step's body: the bot's Round state on a pull request. */
export const readPullState = Effect.fn('Review.readPullState')(function* (
  input: ReadPullStateInput
) {
  const {cwd, number, bot} = input
  const github = yield* GitHub
  const conversation = yield* github.conversation({cwd, number, bot})
  return pullStateOf({conversation, bot})
})
