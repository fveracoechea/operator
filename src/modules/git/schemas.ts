import {Schema} from 'effect'

/** A SHA-1 or SHA-256 object name, as `git rev-parse` prints it. */
export const Sha = Schema.String.check(
  Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u)
).pipe(Schema.brand('Git.Sha'))
export type Sha = typeof Sha.Type

/** A commit of a working tree, kept out of every branch and the real index. */
export class Snapshot extends Schema.Class<
  Snapshot,
  {readonly brand: unique symbol}
>('Git.Snapshot')({
  commit: Sha,
  tree: Sha,
}) {}

/** Lines `start` to `end` of a file, both included, counted from 1. */
export const LineRange = Schema.Struct({start: Schema.Int, end: Schema.Int})
export type LineRange = typeof LineRange.Type

/** The lines a diff adds or changes in one file. */
export const FileRanges = Schema.Struct({
  path: Schema.String,
  ranges: Schema.Array(LineRange),
})
export type FileRanges = typeof FileRanges.Type

/** A detached checkout of one commit, outside the developer's checkout. */
export const Worktree = Schema.Struct({path: Schema.String, commit: Sha})
export type Worktree = typeof Worktree.Type
