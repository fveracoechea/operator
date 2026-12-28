import type {GitHubShape} from './main.ts'
import type {InlineComment, NewReview} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {Sha} from '../git/main.ts'
import {waitForChecks} from './checks.ts'
import {
  createIssueComment,
  editIssueComment,
  issueComments,
} from './comments.ts'
import {conversation} from './conversation.ts'
import {rest} from './gh.ts'
import {ReviewEvent} from './schemas.ts'
import {
  addLabels,
  dismissReview,
  postComment,
  postFileComment,
  removeLabel,
  reply,
  requestTeam,
  resolveThread,
} from './writes.ts'

export interface PullRequestInput {
  readonly cwd: string
  readonly number: number
}

/**
 * Asks `GET user`, which needs a user token, since GitHub answers 403 to the
 * Actions and App tokens CI uses.
 */
export interface ViewerInput {
  readonly cwd: string
}

export interface PostReviewInput {
  readonly cwd: string
  readonly number: number
  readonly review: NewReview
}

const Login = Schema.NullOr(Schema.Struct({login: Schema.String}))

/** The part of `GET /repos/{owner}/{repo}/pulls/{number}` a review reads. */
const PullRequestData = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  html_url: Schema.String,
  head: Schema.Struct({sha: Sha}),
  base: Schema.Struct({ref: Schema.String}),
  user: Login,
})

const Viewer = Schema.Struct({login: Schema.String})

const Side = Schema.Literal('RIGHT')

/** The body of `POST /repos/{owner}/{repo}/pulls/{number}/reviews`. */
const CreateReview = Schema.fromJsonString(
  Schema.Struct({
    commit_id: Sha,
    event: ReviewEvent,
    body: Schema.String,
    comments: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        line: Schema.Int,
        side: Side,
        start_line: Schema.optionalKey(Schema.Int),
        start_side: Schema.optionalKey(Side),
        body: Schema.String,
      })
    ),
  })
)

const CreatedReview = Schema.Struct({id: Schema.Int, html_url: Schema.String})

/** The login GitHub shows for a deleted account, which no viewer ever is. */
export const GHOST = 'ghost'

/** A comment on the new side of the diff, as a range when it spans lines. */
function wireComment(comment: InlineComment) {
  const {path, line, startLine, body} = comment
  return {
    path,
    line,
    side: 'RIGHT' as const,
    ...(startLine === undefined
      ? {}
      : {start_line: startLine, start_side: 'RIGHT' as const}),
    body,
  }
}

export const make = Effect.sync(() => {
  const pullRequest = Effect.fn('GitHub.pullRequest')(function* (
    input: PullRequestInput
  ) {
    const {cwd, number} = input
    const pull = yield* rest({
      cwd,
      path: `repos/{owner}/{repo}/pulls/${number}`,
      schema: PullRequestData,
    })
    return {
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      author: pull.user?.login ?? GHOST,
      headSha: pull.head.sha,
      baseBranch: pull.base.ref,
    }
  })

  const viewer = Effect.fn('GitHub.viewer')(function* (input: ViewerInput) {
    const {login} = yield* rest({cwd: input.cwd, path: 'user', schema: Viewer})
    return login
  })

  const postReview = Effect.fn('GitHub.postReview')(function* (
    input: PostReviewInput
  ) {
    const {cwd, number, review} = input
    const body = yield* Schema.encodeEffect(CreateReview)({
      commit_id: review.commit,
      event: review.event,
      body: review.body,
      comments: review.comments.map(comment => wireComment(comment)),
    }).pipe(Effect.orDie)
    const created = yield* rest({
      cwd,
      method: 'POST',
      path: `repos/{owner}/{repo}/pulls/${number}/reviews`,
      body,
      schema: CreatedReview,
    })
    return {id: created.id, url: created.html_url}
  })

  return {
    pullRequest,
    viewer,
    waitForChecks,
    postReview,
    conversation,
    addLabels,
    removeLabel,
    requestTeam,
    reply,
    resolveThread,
    dismissReview,
    postComment,
    postFileComment,
    issueComments,
    createIssueComment,
    editIssueComment,
  } satisfies GitHubShape
})
