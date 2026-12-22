import {Schema} from 'effect'

/**
 * What one preparation did, with each env file path relative to the worktree:
 * `copied` from the controlling checkout, `kept` because the worktree had its
 * own, and `refused` because the checkout's was not a regular file.
 */
export const Preparation = Schema.Struct({
  worktree: Schema.String,
  controller: Schema.String,
  copied: Schema.Array(Schema.String),
  kept: Schema.Array(Schema.String),
  refused: Schema.Array(Schema.String),
  installed: Schema.Boolean,
})
export type Preparation = typeof Preparation.Type
