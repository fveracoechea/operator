import type {Sha} from '../git/main.ts'
import type {ApprovedReview, Published, ReviewComment} from './schemas.ts'

import {Effect} from 'effect'

import {Markdown} from '../../lib/markdown.ts'
import {GitHub} from '../github/main.ts'
import {HeadMoved} from './errors.ts'

export interface PublishInput {
  readonly cwd: string
  readonly number: number
  readonly commit: Sha
  readonly approved: ApprovedReview
}

const OWN_PULL_REQUEST =
  '> Posted as a comment, since GitHub does not let the author of a pull request approve it or request changes on it.'

/** The body with the reason it went out as a comment, under its verdict. */
function withOwnNote(body: string) {
  const [verdict = '', ...rest] = body.split('\n')
  return [verdict, '', OWN_PULL_REQUEST, ...rest].join('\n')
}

const IN_BODY =
  '> GitHub took no inline comment, since one names a line it does not accept, so each comment is below.'

function placeOf(comment: ReviewComment) {
  return comment.startLine === undefined
    ? `${comment.path}:${comment.line}`
    : `${comment.path}:${comment.startLine}-${comment.line}`
}

/** The body with each comment under its place, for a review with none inline. */
function withComments(body: string, comments: readonly ReviewComment[]) {
  return [
    body,
    '',
    IN_BODY,
    ...comments.flatMap(comment => [
      '',
      `### ${Markdown.code(placeOf(comment))}`,
      '',
      comment.body,
    ]),
  ].join('\n')
}

/**
 * The Publish Step's body: one GitHub review through `gh` as the developer,
 * with inline comments and no hidden marker, posted as a comment on their own
 * pull request, which GitHub lets no author approve or reject, posted with its
 * comments in the body when GitHub rejects one's line, and refused when the
 * pull request's head is no longer the reviewed commit.
 */
export const publishReview = Effect.fn('Review.publish')(function* (
  input: PublishInput
) {
  const {cwd, number, commit, approved} = input
  const github = yield* GitHub
  const pull = yield* github.pullRequest({cwd, number})
  if (pull.headSha !== commit)
    return yield* new HeadMoved({number, reviewed: commit, head: pull.headSha})
  const ownPullRequest =
    approved.event !== 'COMMENT' &&
    pull.author !== GitHub.GHOST &&
    pull.author === (yield* github.viewer({cwd}))
  const event = ownPullRequest ? 'COMMENT' : approved.event
  const text = ownPullRequest ? withOwnNote(approved.body) : approved.body
  const comments = approved.comments.map(({path, line, startLine, body}) => ({
    path,
    line,
    ...(startLine === undefined ? {} : {startLine}),
    body,
  }))
  const {posted, inline} = yield* github
    .postReview({cwd, number, review: {commit, event, body: text, comments}})
    .pipe(
      Effect.map(whole => ({posted: whole, inline: comments.length})),
      Effect.catchIf(
        error => error.reason === 'unprocessable' && comments.length > 0,
        () =>
          github
            .postReview({
              cwd,
              number,
              review: {
                commit,
                event,
                body: withComments(text, approved.comments),
                comments: [],
              },
            })
            .pipe(Effect.map(alone => ({posted: alone, inline: 0})))
      )
    )
  return {
    url: posted.url,
    event,
    intended: approved.event,
    comments: inline,
    ownPullRequest,
  } satisfies Published
})
