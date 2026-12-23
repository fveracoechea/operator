import {Effect, Schema} from 'effect'

import {call, rest} from './gh.ts'

export interface IssueCommentsInput {
  readonly cwd: string
  readonly number: number
}

export interface CreateIssueCommentInput {
  readonly cwd: string
  readonly number: number
  readonly body: string
}

export interface EditIssueCommentInput {
  readonly cwd: string
  readonly commentId: number
  readonly body: string
}

/** The login GitHub shows for a deleted account. */
const GHOST = 'ghost'

const WireComment = Schema.Struct({
  id: Schema.Int,
  body: Schema.NullOr(Schema.String).pipe(Schema.optionalKey),
  user: Schema.NullOr(
    Schema.Struct({login: Schema.String, type: Schema.String})
  ).pipe(Schema.optionalKey),
})

/** `gh api --paginate --slurp` prints every page as one array of pages. */
const Pages = WireComment.pipe(Schema.Array, Schema.Array)

const Body = Schema.fromJsonString(Schema.Struct({body: Schema.String}))

const Ignored = Schema.Unknown

export const issueComments = Effect.fn('GitHub.issueComments')(function* (
  input: IssueCommentsInput
) {
  const {cwd, number} = input
  const path = `repos/{owner}/{repo}/issues/${number}/comments`
  const pages = yield* call({
    cwd,
    request: `api GET ${path}`,
    args: ['api', '--paginate', '--slurp', `${path}?per_page=100`],
    schema: Pages,
  })
  return pages.flat().map(({id, body, user}) => ({
    id,
    author: user?.login ?? GHOST,
    bot: user?.type === 'Bot',
    body: body ?? '',
  }))
})

export const createIssueComment = Effect.fn('GitHub.createIssueComment')(
  function* (input: CreateIssueCommentInput) {
    const {cwd, number, body} = input
    yield* rest({
      cwd,
      method: 'POST',
      path: `repos/{owner}/{repo}/issues/${number}/comments`,
      body: yield* Schema.encodeEffect(Body)({body}).pipe(Effect.orDie),
      schema: Ignored,
    })
  }
)

export const editIssueComment = Effect.fn('GitHub.editIssueComment')(function* (
  input: EditIssueCommentInput
) {
  const {cwd, commentId, body} = input
  yield* rest({
    cwd,
    method: 'PATCH',
    path: `repos/{owner}/{repo}/issues/comments/${commentId}`,
    body: yield* Schema.encodeEffect(Body)({body}).pipe(Effect.orDie),
    schema: Ignored,
  })
})
