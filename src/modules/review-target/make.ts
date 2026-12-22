import type {Sha, Worktree} from '../git/main.ts'
import type {ReviewTargetShape} from './main.ts'
import type {Target} from './schemas.ts'

import {Effect, Match, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {
  BaseNotFound,
  NoDefaultBase,
  NoMergeBase,
  TreeChanged,
} from './errors.ts'
import {Snapshot} from './schemas.ts'

export interface SnapshotInput {
  readonly cwd: string
  readonly target: Target
}

export interface WorktreesInput {
  readonly cwd: string
  readonly snapshot: Snapshot
}

interface WorkingTreeInput {
  readonly cwd: string
  readonly target: typeof Target.cases.WorkingTree.Type
}

interface PullRequestInput {
  readonly cwd: string
  readonly target: typeof Target.cases.PullRequest.Type
}

interface PathsInput {
  readonly cwd: string
  readonly target: typeof Target.cases.Paths.Type
}

/** The base branch, and the ref its tip resolves from when that differs. */
interface BaseInput {
  readonly cwd: string
  readonly head: Sha
  readonly baseBranch: string
  readonly tipRef?: string
}

export const make = Effect.gen(function* () {
  const git = yield* Git
  const github = yield* GitHub

  const baseBranchOf = Effect.fn('ReviewTarget.baseBranchOf')(function* (
    input: WorkingTreeInput
  ) {
    const {cwd, target} = input
    if (target.base !== undefined) return target.base
    const branch = yield* git.defaultBranch({cwd})
    if (Option.isNone(branch)) return yield* new NoDefaultBase()
    return branch.value
  })

  const mergeBaseOf = Effect.fn('ReviewTarget.mergeBaseOf')(function* (
    input: BaseInput
  ) {
    const {cwd, head, baseBranch, tipRef = baseBranch} = input
    const tip = yield* git.resolve({cwd, rev: tipRef})
    if (Option.isNone(tip)) return yield* new BaseNotFound({base: baseBranch})
    const base = yield* git.mergeBase({cwd, head, base: tip.value})
    if (Option.isNone(base)) return yield* new NoMergeBase({base: baseBranch})
    return base.value
  })

  const snapshotWorkingTree = Effect.fn('ReviewTarget.snapshotWorkingTree')(
    function* (input: WorkingTreeInput) {
      const {cwd} = input
      const baseBranch = yield* baseBranchOf(input)
      const {commit: head} = yield* git.snapshot({cwd})
      const base = yield* mergeBaseOf({cwd, head, baseBranch})
      const files = yield* git.addedRanges({cwd, from: base, to: head})
      return Snapshot.cases.WorkingTree.make({head, base, baseBranch, files})
    }
  )

  const snapshotPullRequest = Effect.fn('ReviewTarget.snapshotPullRequest')(
    function* (input: PullRequestInput) {
      const {cwd, target} = input
      const {number} = target
      const {baseBranch} = yield* github.pullRequest({cwd, number})
      const tipRef = `refs/remotes/origin/${baseBranch}`
      const head = yield* git.fetch({
        cwd,
        refs: [
          `refs/pull/${number}/head`,
          `+refs/heads/${baseBranch}:${tipRef}`,
        ],
      })
      const base = yield* mergeBaseOf({cwd, head, baseBranch, tipRef})
      const files = yield* git.addedRanges({cwd, from: base, to: head})
      return Snapshot.cases.PullRequest.make({
        number,
        head,
        base,
        baseBranch,
        files,
      })
    }
  )

  const snapshotPaths = Effect.fn('ReviewTarget.snapshotPaths')(function* (
    input: PathsInput
  ) {
    const {cwd, target} = input
    const {commit: head} = yield* git.snapshot({cwd})
    const committed = yield* git.resolve({cwd, rev: 'HEAD'})
    const base = Option.getOrElse(committed, () => head)
    const root = yield* git.topLevel({cwd})
    const folder = yield* Files.canonical({root: cwd, path: '.'})
    const paths = yield* Effect.forEach(
      target.paths,
      path =>
        Files.canonical({root: folder, path}).pipe(
          Effect.map(found => {
            const fromRoot = Files.relative({root, path: found})
            return fromRoot === '' ? '.' : fromRoot
          })
        ),
      {concurrency: 'unbounded'}
    )
    return Snapshot.cases.Paths.make({head, base, paths})
  })

  const snapshot = Effect.fn('ReviewTarget.snapshot')(function* (
    input: SnapshotInput
  ) {
    const {cwd, target} = input
    return yield* Match.valueTags(target, {
      WorkingTree: workingTree =>
        snapshotWorkingTree({cwd, target: workingTree}),
      PullRequest: pullRequest =>
        snapshotPullRequest({cwd, target: pullRequest}),
      Paths: paths => snapshotPaths({cwd, target: paths}),
    })
  })

  const worktrees = Effect.fn('ReviewTarget.worktrees')(function* (
    input: WorktreesInput
  ) {
    const {cwd, snapshot: frozen} = input
    const head = yield* git.worktree({cwd, commit: frozen.head})
    const base = yield* git.worktree({cwd, commit: frozen.base})
    return {head, base}
  })

  const checkTree = Effect.fn('ReviewTarget.checkTree')(function* (
    worktree: Worktree
  ) {
    const files = yield* git.changedFiles({
      cwd: worktree.path,
      commit: worktree.commit,
    })
    if (files.length > 0)
      return yield* new TreeChanged({worktree: worktree.path, files})
    return undefined
  })

  return {snapshot, worktrees, checkTree} satisfies ReviewTargetShape
})
