import type {ReviewerId} from '../../src/modules/review/main.ts'
import type {Kind} from './judge.ts'

import {Effect} from 'effect'

import {Files} from '../../src/lib/files.ts'
import {PackageRoot} from '../../src/lib/package-root.ts'
import {Subprocess} from '../../src/lib/subprocess.ts'
import {Sha} from '../../src/modules/git/main.ts'
import {SMOKE_SET_FOLDER, folderOf} from './smoke-set.ts'

/**
 * The copy script of the `sync-skills` action, which a Consumer Project runs
 * to install operator's skills.
 */
const SYNC_SKILLS = `${PackageRoot.path}/.github/actions/sync-skills/sync.sh`

/**
 * OpenCode's Agent Directory only, since the embedded host is OpenCode and a
 * second copy under `.claude/skills` would load every skill twice.
 */
const AGENTS = 'opencode'

/** A fixed author and date, so the same fixture gives the same commits. */
const IDENTITY = {
  GIT_AUTHOR_NAME: 'opinion-fixtures',
  GIT_AUTHOR_EMAIL: 'opinion-fixtures@example.com',
  GIT_AUTHOR_DATE: '@0 +0000',
  GIT_COMMITTER_NAME: 'opinion-fixtures',
  GIT_COMMITTER_EMAIL: 'opinion-fixtures@example.com',
  GIT_COMMITTER_DATE: '@0 +0000',
}

interface RunInput {
  readonly cwd: string
  readonly cmd: readonly string[]
}

const run = Effect.fn('Scratch.run')(function* (input: RunInput) {
  const {cwd, cmd} = input
  const result = yield* Subprocess.run({cmd, cwd, env: IDENTITY})
  if (result.exitCode !== 0)
    return yield* Effect.die(
      new Error(`${cmd.join(' ')} failed in ${cwd}:\n${result.stderr}`)
    )
  return result.stdout.trim()
})

interface CommitInput {
  readonly cwd: string
  readonly diff: string
  readonly message: string
}

const commitDiff = Effect.fn('Scratch.commitDiff')(function* (
  input: CommitInput
) {
  const {cwd, diff, message} = input
  yield* run({cwd, cmd: ['git', 'apply', '--whitespace=nowarn', diff]})
  yield* run({cwd, cmd: ['git', 'add', '--all']})
  yield* run({cwd, cmd: ['git', 'commit', '--quiet', '-m', message]})
  return Sha.make(yield* run({cwd, cmd: ['git', 'rev-parse', 'HEAD']}))
})

export interface RepoInput {
  readonly reviewer: ReviewerId
  readonly kinds: readonly Kind[]
}

export interface Repo {
  readonly cwd: string
  readonly base: Sha
  readonly heads: Partial<Record<Kind, Sha>>
}

/**
 * A Reviewer's scratch repo, removed with its Scope: the base commit holds what
 * `sync-skills` installs, `.github/agent-review.json` and the base diff, and
 * each head is the base plus one fixture diff.
 */
const repo = Effect.fn('Scratch.repo')(function* (input: RepoInput) {
  const {reviewer, kinds} = input
  const folder = `${SMOKE_SET_FOLDER}/${folderOf(reviewer)}`
  const cwd = yield* Files.tempFolder
  yield* run({cwd, cmd: ['git', 'init', '--quiet', '--initial-branch=main']})
  yield* run({
    cwd,
    cmd: ['bash', SYNC_SKILLS, `${PackageRoot.path}/skills`, cwd, AGENTS],
  })
  yield* Files.writeText({
    path: `${cwd}/.github/agent-review.json`,
    text: '{}\n',
  })
  const base = yield* commitDiff({
    cwd,
    diff: `${folder}/base.diff`,
    message: 'Base',
  })
  const heads: Partial<Record<Kind, Sha>> = {}
  for (const kind of kinds) {
    yield* run({cwd, cmd: ['git', 'switch', '--quiet', '-c', kind, base]})
    heads[kind] = yield* commitDiff({
      cwd,
      diff: `${folder}/${kind}.diff`,
      message: `The ${kind} diff`,
    })
  }
  return {cwd, base, heads} satisfies Repo
})

export const Scratch = {repo}
