import {Schema} from 'effect'

import {FileRanges, Sha} from '../git/main.ts'

/**
 * The comments in reach: those on a diff's added lines, or every comment in a
 * sweep's files.
 */
export const Scope = Schema.TaggedUnion({
  Diff: {files: Schema.Array(FileRanges)},
  Sweep: {paths: Schema.Array(Schema.String)},
})
export type Scope = typeof Scope.Type

export const FileComments = Schema.Struct({
  path: Schema.String,
  comments: Schema.Int,
})
export type FileComments = typeof FileComments.Type

export const DirectiveCount = Schema.Struct({
  directive: Schema.String,
  count: Schema.Int,
})
export type DirectiveCount = typeof DirectiveCount.Type

/**
 * The whole comment lines in a snapshot, per file that has any, and each
 * directive found in those files.
 */
export const CommentCount = Schema.Struct({
  files: Schema.Array(FileComments),
  total: Schema.Int,
  directives: Schema.Array(DirectiveCount),
})
export type CommentCount = typeof CommentCount.Type

const Path = Schema.String.annotate({
  description: 'The file, relative to the checkout.',
})

const CommentText = Schema.String.annotate({
  description: 'The exact comment text, word for word as the file holds it.',
})

/** A comment Comment Sicko deletes whole, found by its file and exact text. */
export const Deletion = Schema.Struct({path: Path, text: CommentText})
export type Deletion = typeof Deletion.Type

/** The keep-list clause a surviving comment claims. */
export const KeepClause = Schema.Literals([
  'foreign-constraint',
  'public-api',
  'see-link',
  'allowed-tag',
  'justified-suppression',
])
export type KeepClause = typeof KeepClause.Type

export const Keep = Schema.Struct({
  path: Path,
  text: CommentText,
  clause: KeepClause,
})
export type Keep = typeof Keep.Type

export const ReshapeKind = Schema.Literals([
  'rename',
  'extraction',
  'type',
  'test',
  'lint-rule',
  'redesign',
])
export type ReshapeKind = typeof ReshapeKind.Type

/**
 * A symbol to reshape so the code shows what a deleted comment or a suppression
 * said.
 */
export const ReshapeFlag = Schema.Struct({
  path: Path,
  symbol: Schema.String.annotate({
    description: 'The exact symbol to reshape, inside the scope.',
  }),
  comment: CommentText.annotate({
    description: 'The deleted comment or the suppression, word for word.',
  }),
  kind: ReshapeKind,
  reason: Schema.String.annotate({description: 'One line of why.'}),
})
export type ReshapeFlag = typeof ReshapeFlag.Type

/**
 * Comment Sicko's report: what to delete, what stays and why, and what to
 * reshape.
 */
export const Judged = Schema.Struct({
  deletions: Schema.Array(Deletion),
  keeps: Schema.Array(Keep),
  flags: Schema.Array(ReshapeFlag),
})
export type Judged = typeof Judged.Type

/**
 * Why Apply left a deletion out: its text is not a comment it can place
 * exactly, it lies outside the scope, or it holds a directive.
 */
export const SkipReason = Schema.Literals([
  'unplaceable',
  'out-of-scope',
  'suppression',
  'legal',
  'knip-tag',
  'directive',
])
export type SkipReason = typeof SkipReason.Type

export const Skip = Schema.Struct({
  path: Schema.String,
  text: Schema.String,
  reason: SkipReason,
})
export type Skip = typeof Skip.Type

/** The deletions Apply made, committed on the head commit, and those it skipped. */
export const Applied = Schema.Struct({
  commit: Sha,
  deletions: Schema.Array(Deletion),
  skips: Schema.Array(Skip),
})
export type Applied = typeof Applied.Type

/** Why a changed file fails the comments-only check. */
export const FileViolationReason = Schema.Literals([
  'code-changed',
  'added',
  'deleted',
  'unparsable',
])

export const FileViolation = Schema.Struct({
  path: Schema.String,
  reason: FileViolationReason,
})

export const DirectiveDrop = Schema.Struct({
  directive: Schema.String,
  before: Schema.Int,
  after: Schema.Int,
})

/**
 * The count after a comments-only cleanup, the files whose code is proven
 * unchanged, and the type-only files whose code erases to nothing, which a
 * person checks.
 */
export const Verified = Schema.Struct({
  after: CommentCount,
  checked: Schema.Array(Schema.String),
  byHand: Schema.Array(Schema.String),
})
export type Verified = typeof Verified.Type
