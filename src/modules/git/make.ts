import type {GitShape} from './main.ts'
import type {RunInput} from './run.ts'
import type {Worktree} from './schemas.ts'

import {Effect, Option, Semaphore} from 'effect'

import {Files} from '../../lib/files.ts'
import {Diffs} from './diffs.ts'
import {GitFailed} from './errors.ts'
import {untilWhole} from './retry.ts'
import {DIFF, run, runLine} from './run.ts'
import {Sha, Snapshot} from './schemas.ts'
import {WorkingTree} from './working-tree.ts'

export interface TreeHashInput {
  readonly cwd: string
}

export interface SnapshotInput {
  readonly cwd: string
}

export interface TopLevelInput {
  readonly cwd: string
}

export interface GrepCountInput {
  readonly cwd: string
  readonly commit: Sha
  readonly pattern: string
  readonly paths: readonly string[]
}

export interface GrepMatchesInput {
  readonly cwd: string
  readonly commit: Sha
  readonly fixed: readonly string[]
  readonly paths: readonly string[]
}

export interface GrepMatch {
  readonly path: string
  readonly match: string
}

export interface MatchCount {
  readonly path: string
  readonly count: number
}

export interface ResolveInput {
  readonly cwd: string
  readonly rev: string
}

export interface DefaultBranchInput {
  readonly cwd: string
}

export interface MergeBaseInput {
  readonly cwd: string
  readonly head: Sha
  readonly base: Sha
}

export interface WorktreeInput {
  readonly cwd: string
  readonly commit: Sha
}

export interface FetchInput {
  readonly cwd: string
  readonly refs: readonly string[]
}

export interface ChangedFilesInput {
  readonly cwd: string
  readonly commit: Sha
}

export interface ShowInput {
  readonly cwd: string
  readonly commit: Sha
  readonly path: string
}

export interface ListFilesInput {
  readonly cwd: string
  readonly commit: Sha
  readonly paths: readonly string[]
}

export interface CommitPathsInput {
  readonly cwd: string
  readonly parent: Sha
  readonly paths: readonly string[]
}

export interface EntriesInput {
  readonly cwd: string
  readonly commit: Sha
  readonly paths: readonly string[]
}

/** A tracked path and whether it is a file, a link or anything else. */
export interface Entry {
  readonly path: string
  readonly kind: 'file' | 'link' | 'other'
}

export interface InitInput {
  readonly cwd: string
}

/**
 * Fixed names and dates for a snapshot commit, so the same tree on the same
 * parent always gives the same commit.
 */
const SNAPSHOT_IDENTITY = {
  GIT_AUTHOR_NAME: 'operator',
  GIT_AUTHOR_EMAIL: 'operator@localhost',
  GIT_AUTHOR_DATE: '@0 +0000',
  GIT_COMMITTER_NAME: 'operator',
  GIT_COMMITTER_EMAIL: 'operator@localhost',
  GIT_COMMITTER_DATE: '@0 +0000',
}

/**
 * Git reads the repo to act on from `GIT_DIR` and `GIT_WORK_TREE` before the
 * working directory, and sets both for a hook.
 */
const NO_INHERITED_REPO = {GIT_DIR: undefined, GIT_WORK_TREE: undefined}

/** `git grep` exits 1 when no line matches. */
const NO_MATCH = 1

/**
 * `rev-parse --verify --quiet`, `symbolic-ref --quiet` and `merge-base` exit 1
 * when there is no answer.
 */
const NONE = 1

/** `git ls-tree` modes. */
const KINDS: Readonly<Record<string, Entry['kind']>> = {
  '100644': 'file',
  '100755': 'file',
  '120000': 'link',
}

interface ParseCountsInput {
  readonly output: string
  readonly commit: Sha
}

function parseCounts(input: ParseCountsInput): readonly MatchCount[] {
  const {output, commit} = input
  const prefix = `${commit}:`
  return output
    .split('\n')
    .filter(line => line.startsWith(prefix))
    .map(line => {
      const colon = line.lastIndexOf(':')
      return {
        path: line.slice(prefix.length, colon),
        count: Number.parseInt(line.slice(colon + 1), 10),
      }
    })
}

/**
 * Git through its CLI, with one `git worktree add` or `remove` at a time, since
 * git fails an add or remove that reads the admin folder of a worktree another
 * add or remove is still writing or deleting.
 */
export const make = Effect.gen(function* () {
  const worktrees = yield* Semaphore.make(1)
  const git = run
  const line = runLine

  const treeHash = Effect.fn('Git.treeHash')(function* (input: TreeHashInput) {
    const {cwd} = input
    const realIndex = yield* line({
      cwd,
      args: ['rev-parse', '--path-format=absolute', '--git-path', 'index'],
    })
    const folder = yield* Files.tempFolder
    const index = `${folder}/index`
    if (yield* Files.exists(realIndex))
      yield* Files.copy({from: realIndex, to: index})
    const env = {GIT_INDEX_FILE: index}
    yield* git({cwd, args: ['add', '--all'], env})
    const tree = yield* line({cwd, args: ['write-tree'], env})
    return Sha.make(tree)
  }, Effect.scoped)

  const snapshot = Effect.fn('Git.snapshot')(function* (input: SnapshotInput) {
    const {cwd} = input
    const tree = yield* treeHash({cwd})
    const head = yield* line({
      cwd,
      args: ['rev-parse', '--verify', '--quiet', 'HEAD'],
      okCodes: [0, 1],
    })
    const parent = head === '' ? [] : ['-p', head]
    const commit = yield* line({
      cwd,
      args: ['commit-tree', tree, ...parent, '-m', 'operator snapshot'],
      env: SNAPSHOT_IDENTITY,
    })
    yield* git({
      cwd,
      args: ['update-ref', `refs/operator/snapshots/${commit}`, commit],
    })
    return new Snapshot({commit: Sha.make(commit), tree})
  })

  const grepCount = Effect.fn('Git.grepCount')(function* (
    input: GrepCountInput
  ) {
    const {cwd, commit, pattern, paths} = input
    const result = yield* git({
      cwd,
      args: ['grep', '-I', '-c', '-E', '-e', pattern, commit, '--', ...paths],
      okCodes: [0, NO_MATCH],
    })
    return parseCounts({output: result.stdout, commit})
  })

  const grepMatches = Effect.fn('Git.grepMatches')(function* (
    input: GrepMatchesInput
  ) {
    const {cwd, commit, fixed, paths} = input
    const patterns = fixed.flatMap(text => ['-e', text])
    const result = yield* git({
      cwd,
      args: ['grep', '-I', '-o', '-F', ...patterns, commit, '--', ...paths],
      okCodes: [0, NO_MATCH],
    })
    const prefix = `${commit}:`
    return result.stdout
      .split('\n')
      .filter(found => found.startsWith(prefix))
      .map(found => {
        const colon = found.lastIndexOf(':')
        return {
          path: found.slice(prefix.length, colon),
          match: found.slice(colon + 1),
        }
      })
  })

  const answer = Effect.fn('Git.answer')(function* (input: RunInput) {
    const result = yield* git({...input, okCodes: [0, NONE]})
    const text = result.stdout.trim()
    return result.exitCode === NONE || text === ''
      ? Option.none<string>()
      : Option.some(text)
  })

  const resolve = Effect.fn('Git.resolve')(function* (input: ResolveInput) {
    const {cwd, rev} = input
    const commit = yield* answer({
      cwd,
      args: [
        'rev-parse',
        '--verify',
        '--quiet',
        '--end-of-options',
        `${rev}^{commit}`,
      ],
    })
    return Option.map(commit, value => Sha.make(value))
  })

  const defaultBranch = Effect.fn('Git.defaultBranch')(function* (
    input: DefaultBranchInput
  ) {
    const {cwd} = input
    return yield* answer({
      cwd,
      args: ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'],
    })
  })

  const mergeBase = Effect.fn('Git.mergeBase')(function* (
    input: MergeBaseInput
  ) {
    const {cwd, head, base} = input
    const commit = yield* answer({cwd, args: ['merge-base', head, base]})
    return Option.map(commit, value => Sha.make(value))
  })

  const worktree = Effect.fn('Git.worktree')(function* (input: WorktreeInput) {
    const {cwd, commit} = input
    const folder = yield* Files.tempFolder
    const path = `${folder}/worktree`
    function remove(created: string) {
      return untilWhole(
        git({cwd, args: ['worktree', 'remove', '--force', created]})
      )
    }
    return yield* Effect.acquireRelease(
      git({
        cwd,
        args: ['worktree', 'add', '--quiet', '--detach', path, commit],
      }).pipe(
        untilWhole,
        Effect.tapError(() => Effect.ignore(remove(path))),
        worktrees.withPermits(1),
        Effect.as<Worktree>({path, commit})
      ),
      created =>
        remove(created.path).pipe(worktrees.withPermits(1), Effect.orDie)
    )
  })

  const fetch = Effect.fn('Git.fetch')(function* (input: FetchInput) {
    const {cwd, refs} = input
    yield* git({
      cwd,
      args: ['fetch', '--quiet', '--no-tags', 'origin', ...refs],
    })
    const fetched = yield* line({
      cwd,
      args: ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'],
    })
    return Sha.make(fetched)
  })

  const changedFiles = Effect.fn('Git.changedFiles')(function* (
    input: ChangedFilesInput
  ) {
    const {cwd, commit} = input
    const folder = yield* Files.tempFolder
    const env = {GIT_INDEX_FILE: `${folder}/index`}
    yield* git({cwd, args: ['read-tree', commit], env})
    const result = yield* git({
      cwd,
      args: [...DIFF, '-z', '--name-only', commit],
      env,
    })
    return result.stdout.split('\0').filter(Boolean)
  }, Effect.scoped)

  const topLevel = Effect.fn('Git.topLevel')(function* (input: TopLevelInput) {
    const {cwd} = input
    return yield* line({cwd, args: ['rev-parse', '--show-toplevel']})
  })

  const show = Effect.fn('Git.show')(function* (input: ShowInput) {
    const {cwd, commit, path} = input
    const blob = yield* answer({
      cwd,
      args: ['rev-parse', '--verify', '--quiet', `${commit}:${path}`],
    })
    if (Option.isNone(blob)) return Option.none<string>()
    const result = yield* git({cwd, args: ['cat-file', 'blob', blob.value]})
    return Option.some(result.stdout)
  })

  const listFiles = Effect.fn('Git.listFiles')(function* (
    input: ListFilesInput
  ) {
    const {cwd, commit, paths} = input
    const result = yield* git({
      cwd,
      args: ['ls-tree', '-r', '-z', '--name-only', commit, '--', ...paths],
    })
    return result.stdout.split('\0').filter(Boolean)
  })

  const commitPaths = Effect.fn('Git.commitPaths')(function* (
    input: CommitPathsInput
  ) {
    const {cwd, parent, paths} = input
    const folder = yield* Files.tempFolder
    const env = {GIT_INDEX_FILE: `${folder}/index`}
    yield* git({cwd, args: ['read-tree', parent], env})
    if (paths.length > 0) yield* git({cwd, args: ['add', '--', ...paths], env})
    const tree = yield* line({cwd, args: ['write-tree'], env})
    const commit = yield* line({
      cwd,
      args: ['commit-tree', tree, '-p', parent, '-m', 'operator commit'],
      env: SNAPSHOT_IDENTITY,
    })
    return Sha.make(commit)
  }, Effect.scoped)

  const entries = Effect.fn('Git.entries')(function* (input: EntriesInput) {
    const {cwd, commit, paths} = input
    const result = yield* git({
      cwd,
      args: ['ls-tree', '-r', '-z', commit, '--', ...paths],
    })
    return result.stdout
      .split('\0')
      .filter(Boolean)
      .map((row): Entry => {
        const tab = row.indexOf('\t')
        const [mode = ''] = row.slice(0, tab).split(' ')
        return {path: row.slice(tab + 1), kind: KINDS[mode] ?? 'other'}
      })
  })

  const init = Effect.fn('Git.init')(function* (input: InitInput) {
    const {cwd} = input
    const args = ['init', '--quiet']
    const own = `${cwd}/.git`
    if ((yield* Files.isFolder(own)) || (yield* Files.exists(own)))
      return yield* new GitFailed({
        args,
        stderr: `${own} exists, so ${cwd} is already a repo.`,
      })
    yield* git({cwd, args, env: NO_INHERITED_REPO})
    return undefined
  })

  return {
    ...WorkingTree,
    grepMatches,
    show,
    listFiles,
    commitPaths,
    ...Diffs,
    entries,
    init,
    treeHash,
    snapshot,
    grepCount,
    resolve,
    defaultBranch,
    mergeBase,
    worktree,
    fetch,
    changedFiles,
    topLevel,
  } satisfies GitShape
})
