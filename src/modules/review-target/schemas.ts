import {Match, Schema} from 'effect'

import {FileRanges, Sha, Worktree} from '../git/main.ts'

/**
 * What one run reads: the working tree against a base branch, which defaults
 * to the origin remote's default branch, a pull request on origin, or a set of
 * paths.
 */
export const Target = Schema.TaggedUnion({
  WorkingTree: {base: Schema.optionalKey(Schema.String)},
  PullRequest: {number: Schema.Int.check(Schema.isGreaterThan(0))},
  Paths: {paths: Schema.NonEmptyArray(Schema.String)},
})
export type Target = typeof Target.Type

/**
 * A Target frozen as commits: `head` holds the code under review, and `base`
 * is the commit guidance loads from, the merge-base for a WorkingTree or a
 * PullRequest and HEAD for Paths.
 */
export const Snapshot = Schema.TaggedUnion({
  WorkingTree: {
    head: Sha,
    base: Sha,
    baseBranch: Schema.String,
    files: Schema.Array(FileRanges),
  },
  PullRequest: {
    number: Schema.Int,
    head: Sha,
    base: Sha,
    baseBranch: Schema.String,
    files: Schema.Array(FileRanges),
  },
  Paths: {
    head: Sha,
    base: Sha,
    paths: Schema.NonEmptyArray(Schema.String),
  },
})
export type Snapshot = typeof Snapshot.Type

/** The detached head and base worktrees of one Snapshot. */
export const Worktrees = Schema.Struct({head: Worktree, base: Worktree})
export type Worktrees = typeof Worktrees.Type

/** The lines a WorkingTree or a PullRequest adds, and none for Paths. */
export function filesOf(snapshot: Snapshot) {
  return Match.valueTags(snapshot, {
    WorkingTree: ({files}) => files,
    PullRequest: ({files}) => files,
    Paths: () => [],
  })
}
