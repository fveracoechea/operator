import type {Sha} from '../git/main.ts'
import type {FileComment, InlineComment} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {graphql, rest} from './gh.ts'

export interface LabelsInput {
  readonly cwd: string
  readonly number: number
  readonly labels: readonly string[]
}

export interface RemoveLabelInput {
  readonly cwd: string
  readonly number: number
  readonly label: string
}

export interface RequestTeamInput {
  readonly cwd: string
  readonly number: number
  readonly team: string
}

export interface ReplyInput {
  readonly cwd: string
  readonly number: number
  readonly commentId: number
  readonly body: string
}

export interface ResolveThreadInput {
  readonly cwd: string
  readonly thread: string
}

export interface DismissReviewInput {
  readonly cwd: string
  readonly number: number
  readonly review: number
  readonly message: string
}

export interface PostCommentInput {
  readonly cwd: string
  readonly number: number
  readonly commit: Sha
  readonly comment: InlineComment
}

export interface PostFileCommentInput {
  readonly cwd: string
  readonly number: number
  readonly commit: Sha
  readonly comment: FileComment
}

const Side = Schema.Literal('RIGHT')

/** A write's answer, which no Round reads. */
const Ignored = Schema.Unknown

const Json = Schema.fromJsonString(Schema.Unknown)

const RESOLVE = `mutation($thread: ID!) {
  resolveReviewThread(input: {threadId: $thread}) { thread { isResolved } }
}`

const Resolved = Schema.Struct({
  data: Schema.Struct({
    resolveReviewThread: Schema.Struct({
      thread: Schema.Struct({isResolved: Schema.Boolean}),
    }),
  }),
})

const WireComment = Schema.Struct({
  commit_id: Schema.String,
  path: Schema.String,
  line: Schema.Int,
  side: Side,
  start_line: Schema.optionalKey(Schema.Int),
  start_side: Schema.optionalKey(Side),
  body: Schema.String,
})

const WireFileComment = Schema.Struct({
  commit_id: Schema.String,
  path: Schema.String,
  subject_type: Schema.Literal('file'),
  body: Schema.String,
})

function bodyOf(value: unknown) {
  return Schema.encodeEffect(Json)(value).pipe(Effect.orDie)
}

export const addLabels = Effect.fn('GitHub.addLabels')(function* (
  input: LabelsInput
) {
  const {cwd, number, labels} = input
  yield* rest({
    cwd,
    method: 'POST',
    path: `repos/{owner}/{repo}/issues/${number}/labels`,
    body: yield* bodyOf({labels}),
    schema: Ignored,
  })
})

/** Removes a label, where one a person removed first is already gone. */
export const removeLabel = Effect.fn('GitHub.removeLabel')(function* (
  input: RemoveLabelInput
) {
  const {cwd, number, label} = input
  yield* rest({
    cwd,
    method: 'DELETE',
    path: `repos/{owner}/{repo}/issues/${number}/labels/${encodeURIComponent(label)}`,
    schema: Ignored,
  }).pipe(
    Effect.catchIf(
      error => error.reason === 'not-found',
      () => Effect.void
    )
  )
})

/** Asks a team of the repo's owner for a review, by the team's slug. */
export const requestTeam = Effect.fn('GitHub.requestTeam')(function* (
  input: RequestTeamInput
) {
  const {cwd, number, team} = input
  yield* rest({
    cwd,
    method: 'POST',
    path: `repos/{owner}/{repo}/pulls/${number}/requested_reviewers`,
    body: yield* bodyOf({team_reviewers: [team]}),
    schema: Ignored,
  })
})

export const reply = Effect.fn('GitHub.reply')(function* (input: ReplyInput) {
  const {cwd, number, commentId, body} = input
  yield* rest({
    cwd,
    method: 'POST',
    path: `repos/{owner}/{repo}/pulls/${number}/comments/${commentId}/replies`,
    body: yield* bodyOf({body}),
    schema: Ignored,
  })
})

export const resolveThread = Effect.fn('GitHub.resolveThread')(function* (
  input: ResolveThreadInput
) {
  const {cwd, thread} = input
  yield* graphql({
    cwd,
    name: 'resolveReviewThread',
    query: RESOLVE,
    variables: {thread},
    schema: Resolved,
  })
})

export const dismissReview = Effect.fn('GitHub.dismissReview')(function* (
  input: DismissReviewInput
) {
  const {cwd, number, review, message} = input
  yield* rest({
    cwd,
    method: 'PUT',
    path: `repos/{owner}/{repo}/pulls/${number}/reviews/${review}/dismissals`,
    body: yield* bodyOf({message, event: 'DISMISS'}),
    schema: Ignored,
  })
})

/** One inline comment alone, outside any review. */
export const postComment = Effect.fn('GitHub.postComment')(function* (
  input: PostCommentInput
) {
  const {cwd, number, commit, comment} = input
  const {path, line, startLine, body} = comment
  const wire = yield* Schema.encodeEffect(Schema.fromJsonString(WireComment))({
    commit_id: commit,
    path,
    line,
    side: 'RIGHT',
    ...(startLine === undefined
      ? {}
      : {start_line: startLine, start_side: 'RIGHT'}),
    body,
  }).pipe(Effect.orDie)
  yield* rest({
    cwd,
    method: 'POST',
    path: `repos/{owner}/{repo}/pulls/${number}/comments`,
    body: wire,
    schema: Ignored,
  })
})

/**
 * One comment alone on a whole file, which GitHub's REST reference takes with
 * `subject_type: file` and no line.
 */
export const postFileComment = Effect.fn('GitHub.postFileComment')(function* (
  input: PostFileCommentInput
) {
  const {cwd, number, commit, comment} = input
  const wire = yield* Schema.encodeEffect(
    Schema.fromJsonString(WireFileComment)
  )({
    commit_id: commit,
    path: comment.path,
    subject_type: 'file',
    body: comment.body,
  }).pipe(Effect.orDie)
  yield* rest({
    cwd,
    method: 'POST',
    path: `repos/{owner}/{repo}/pulls/${number}/comments`,
    body: wire,
    schema: Ignored,
  })
})
