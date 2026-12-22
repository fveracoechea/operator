import type {Sha} from '../git/main.ts'
import type {GitHubError, InlineComment} from '../github/main.ts'
import type {
  RoundContext,
  RoundOutcome,
  RoundPublished,
  RoundReview,
} from './schemas.ts'

import {Effect, Match} from 'effect'

import {GitHub} from '../github/main.ts'
import {isOptIn} from './roster.ts'

export interface PublishRoundInput {
  readonly cwd: string
  readonly number: number
  readonly head: Sha
  readonly outcome: RoundOutcome
  readonly context: RoundContext
}

interface SettleInput {
  readonly what: string
  readonly write: Effect.Effect<void, GitHubError>
}

/** A write that fails becomes a failure to report, and the others still run. */
function settle(input: SettleInput) {
  return input.write.pipe(
    Effect.as<readonly string[]>([]),
    Effect.catchTag('GitHub.GitHubError', error =>
      Effect.succeed([`${input.what}: ${error.message}`])
    )
  )
}

function inline(comment: RoundReview['comments'][number]): InlineComment {
  const {path, line, startLine, body} = comment
  return {path, line, ...(startLine === undefined ? {} : {startLine}), body}
}

function onFile(comment: InlineComment) {
  const {path, line, startLine, body} = comment
  const lines =
    startLine === undefined ? `line ${line}` : `lines ${startLine} to ${line}`
  return {
    path,
    body: `On ${lines}, where GitHub takes no comment.\n\n${body}`,
  }
}

interface PostInput {
  readonly cwd: string
  readonly number: number
  readonly head: Sha
  readonly review: RoundReview
}

/**
 * Posts the Round as one review, and when GitHub rejects an anchor, posts the
 * review alone and then each inline comment alone, on its file when GitHub
 * rejects its line, so every comment GitHub takes keeps its finding's thread,
 * and a comment that fails for any reason is a failure to report, since the
 * Round is posted and a rerun writes nothing.
 */
const postRound = Effect.fnUntraced(function* (input: PostInput) {
  const {cwd, number, head, review} = input
  const github = yield* GitHub
  const comments = review.comments.map(comment => inline(comment))
  const whole = github.postReview({
    cwd,
    number,
    review: {commit: head, event: review.event, body: review.body, comments},
  })
  return yield* whole.pipe(
    Effect.map(posted => ({posted, alone: [] as readonly string[]})),
    Effect.catchIf(
      error => error.reason === 'unprocessable' && comments.length > 0,
      () =>
        Effect.gen(function* () {
          const posted = yield* github.postReview({
            cwd,
            number,
            review: {
              commit: head,
              event: review.event,
              body: review.body,
              comments: [],
            },
          })
          const alone = yield* Effect.forEach(
            comments,
            comment =>
              github.postComment({cwd, number, commit: head, comment}).pipe(
                Effect.catchIf(
                  error => error.reason === 'unprocessable',
                  () =>
                    github.postFileComment({
                      cwd,
                      number,
                      commit: head,
                      comment: onFile(comment),
                    })
                ),
                Effect.as<readonly string[]>([]),
                Effect.catchTag('GitHub.GitHubError', error =>
                  Effect.succeed([
                    `comment on ${comment.path}:${comment.line}: ${error.message}`,
                  ])
                )
              ),
            {concurrency: 1}
          )
          return {posted, alone: alone.flat()}
        })
    )
  )
})

interface ReviewInput {
  readonly cwd: string
  readonly number: number
  readonly head: Sha
  readonly review: RoundReview
  readonly context: RoundContext
}

/**
 * Writes a Round: the labels it removes first and alone, since the review may
 * approve only once they are gone, then the labels and review request, the
 * review, the replies and the resolutions, and last the dismissals, so a
 * failed post leaves the earlier requests for changes in place and no reply
 * for a rerun to repeat.
 */
const publishReview = Effect.fnUntraced(function* (input: ReviewInput) {
  const {cwd, number, head, review, context} = input
  const github = yield* GitHub
  yield* Effect.forEach(
    review.unlabel,
    label => github.removeLabel({cwd, number, label}),
    {concurrency: 'unbounded'}
  )
  const team = context.team?.split('/')[1]
  const asked = yield* Effect.forEach(
    [
      ...(review.labels.length === 0
        ? []
        : [
            settle({
              what: `label ${review.labels.join(', ')}`,
              write: github.addLabels({cwd, number, labels: review.labels}),
            }),
          ]),
      ...(review.requestReview && team !== undefined
        ? [
            settle({
              what: 'review request',
              write: github.requestTeam({cwd, number, team}),
            }),
          ]
        : []),
    ],
    write => write,
    {concurrency: 'unbounded'}
  )
  const {posted, alone} = yield* postRound({cwd, number, head, review})
  const replied = yield* Effect.forEach(
    review.replies,
    ({commentId, body}) =>
      settle({
        what: `reply to ${commentId}`,
        write: github.reply({cwd, number, commentId, body}),
      }),
    {concurrency: 'unbounded'}
  )
  const resolved = yield* Effect.forEach(
    review.resolve,
    thread =>
      settle({
        what: `resolve thread ${thread}`,
        write: github.resolveThread({cwd, thread}),
      }),
    {concurrency: 'unbounded'}
  )
  const dismissed = yield* Effect.forEach(
    review.dismiss,
    id =>
      settle({
        what: `dismiss review ${id}`,
        write: github.dismissReview({
          cwd,
          number,
          review: id,
          message: 'A later Round has no open blocker.',
        }),
      }),
    {concurrency: 'unbounded'}
  )
  return {
    _tag: 'Posted',
    round: review.round,
    event: review.event,
    url: posted.url,
    comments: review.comments.length - alone.length,
    replies: review.replies.length,
    resolved: resolved.filter(failures => failures.length === 0).length,
    incomplete: review.incomplete.filter(({reviewer}) => !isOptIn(reviewer))
      .length,
    failures: [...asked, ...replied, ...resolved, ...dismissed]
      .flat()
      .concat(alone),
  } satisfies RoundPublished
})

/**
 * The bot publish Step's body: it writes the Round's review with its markers,
 * or a refusal with no Round marker, or nothing when the Round is already on
 * the pull request.
 */
export const publishRound = Effect.fn('Review.publishRound')(function* (
  input: PublishRoundInput
) {
  const {cwd, number, head, outcome, context} = input
  const github = yield* GitHub
  return yield* Match.valueTags(outcome, {
    AlreadyPosted: posted =>
      Effect.succeed<RoundPublished>({
        _tag: 'AlreadyPosted',
        ...(posted.round === undefined ? {} : {round: posted.round}),
      }),
    Refusal: ({message, body}) =>
      github
        .postReview({
          cwd,
          number,
          review: {commit: head, event: 'COMMENT', body, comments: []},
        })
        .pipe(Effect.as<RoundPublished>({_tag: 'Refused', message})),
    Review: ({review}) => publishReview({cwd, number, head, review, context}),
  })
})
