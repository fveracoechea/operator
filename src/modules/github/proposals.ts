import {Effect, Schema} from 'effect'

import {rest} from './gh.ts'

const Ref = Schema.Struct({object: Schema.Struct({sha: Schema.String})})
const Compare = Schema.Struct({
  commits: Schema.Array(
    Schema.Struct({
      author: Schema.NullOr(Schema.Struct({login: Schema.String})),
    })
  ),
})
const Pulls = Schema.Array(
  Schema.Struct({
    number: Schema.Int,
    html_url: Schema.String,
    state: Schema.String,
    closed_at: Schema.NullOr(Schema.String),
  })
)
const Content = Schema.Struct({sha: Schema.String})
const Created = Schema.Struct({html_url: Schema.String})
const Ignored = Schema.Unknown

const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

interface WriteInput {
  readonly cwd: string
  readonly method: 'POST' | 'PUT' | 'PATCH'
  readonly path: string
  readonly body: unknown
}

const write = Effect.fnUntraced(function* (input: WriteInput) {
  const {cwd, method, path} = input
  const body = yield* json(input.body).pipe(Effect.orDie)
  yield* rest({cwd, method, path, body, schema: Ignored})
})

/** A branch of `repo`, which is owner/name. */
export interface BranchInput {
  readonly cwd: string
  readonly repo: string
  readonly branch: string
}

export const branchHead = Effect.fn('GitHub.branchHead')(function* (
  input: BranchInput
) {
  const {cwd, repo, branch} = input
  const ref = yield* rest({
    cwd,
    path: `repos/${repo}/git/ref/heads/${branch}`,
    schema: Ref,
  })
  return ref.object.sha
})

export interface SetBranchInput extends BranchInput {
  readonly sha: string
}

export function createBranch(input: SetBranchInput) {
  const {cwd, repo, branch, sha} = input
  return write({
    cwd,
    method: 'POST',
    path: `repos/${repo}/git/refs`,
    body: {ref: `refs/heads/${branch}`, sha},
  })
}

/** Moves a branch to a commit, whatever commits the branch held. */
export function resetBranch(input: SetBranchInput) {
  const {cwd, repo, branch, sha} = input
  return write({
    cwd,
    method: 'PATCH',
    path: `repos/${repo}/git/refs/heads/${branch}`,
    body: {sha, force: true},
  })
}

export interface BranchAuthorsInput extends BranchInput {
  readonly base: string
}

/**
 * The login of each commit a branch holds beyond `base`, or `undefined` for a
 * commit GitHub ties to no account.
 */
export const branchAuthors = Effect.fn('GitHub.branchAuthors')(function* (
  input: BranchAuthorsInput
) {
  const {cwd, repo, branch, base} = input
  const {commits} = yield* rest({
    cwd,
    path: `repos/${repo}/compare/${base}...${branch}`,
    schema: Compare,
  })
  return commits.map(commit => commit.author?.login)
})

/** Every pull request of a branch, open or closed. */
export const branchPulls = Effect.fn('GitHub.branchPulls')(function* (
  input: BranchInput
) {
  const {cwd, repo, branch} = input
  const owner = repo.split('/')[0] ?? ''
  const pulls = yield* rest({
    cwd,
    path: `repos/${repo}/pulls?state=all&head=${encodeURIComponent(`${owner}:${branch}`)}`,
    schema: Pulls,
  })
  return pulls.map(pull => ({
    number: pull.number,
    url: pull.html_url,
    open: pull.state === 'open',
    ...(pull.closed_at === null ? {} : {closedAt: pull.closed_at}),
  }))
})

export interface BranchFileInput extends BranchInput {
  readonly path: string
}

/** The blob of a file on a branch, which a write that replaces it names. */
export const fileBlob = Effect.fn('GitHub.fileBlob')(function* (
  input: BranchFileInput
) {
  const {cwd, repo, branch, path} = input
  const content = yield* rest({
    cwd,
    path: `repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    schema: Content,
  })
  return content.sha
})

/** One file to commit, where `replaces` is its blob from {@link fileBlob}. */
export interface WriteFileInput extends BranchFileInput {
  readonly message: string
  readonly text: string
  readonly replaces?: string
}

/** Commits one file to a branch. */
export function writeFile(input: WriteFileInput) {
  const {cwd, repo, branch, path, message, text, replaces} = input
  return write({
    cwd,
    method: 'PUT',
    path: `repos/${repo}/contents/${path}`,
    body: {
      message,
      content: Buffer.from(text).toString('base64'),
      branch,
      ...(replaces === undefined ? {} : {sha: replaces}),
    },
  })
}

export interface OpenPullInput extends BranchInput {
  readonly base: string
  readonly title: string
  readonly body: string
}

/** Opens a pull request from a branch to `base`, and gives its URL. */
export const openPull = Effect.fn('GitHub.openPull')(function* (
  input: OpenPullInput
) {
  const {cwd, repo, branch, base, title, body} = input
  const created = yield* rest({
    cwd,
    method: 'POST',
    path: `repos/${repo}/pulls`,
    body: yield* json({title, head: branch, base, body}).pipe(Effect.orDie),
    schema: Created,
  })
  return created.html_url
})

/** New text for one pull request of `repo`, which is owner/name. */
export interface PullTextInput {
  readonly cwd: string
  readonly repo: string
  readonly number: number
  readonly body: string
}

export function editPull(input: PullTextInput) {
  const {cwd, repo, number, body} = input
  return write({
    cwd,
    method: 'PATCH',
    path: `repos/${repo}/pulls/${number}`,
    body: {body},
  })
}

export function commentOnPull(input: PullTextInput) {
  const {cwd, repo, number, body} = input
  return write({
    cwd,
    method: 'POST',
    path: `repos/${repo}/issues/${number}/comments`,
    body: {body},
  })
}
