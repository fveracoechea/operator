import type {GitFailed, Worktree} from '../git/main.ts'
import type {GitHubError} from '../github/main.ts'
import type {
  BaseNotFound,
  NoDefaultBase,
  NoMergeBase,
  TreeChanged,
} from './errors.ts'
import type {SnapshotInput, WorktreesInput} from './make.ts'
import type {Snapshot, Worktrees} from './schemas.ts'
import type {Effect, Scope} from 'effect'

import {Context, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {make} from './make.ts'
import {filesOf} from './schemas.ts'

export interface ReviewTargetShape {
  readonly snapshot: (
    input: SnapshotInput
  ) => Effect.Effect<
    Snapshot,
    GitFailed | GitHubError | BaseNotFound | NoDefaultBase | NoMergeBase
  >
  readonly worktrees: (
    input: WorktreesInput
  ) => Effect.Effect<Worktrees, GitFailed, Scope.Scope>
  readonly checkTree: (
    worktree: Worktree
  ) => Effect.Effect<void, GitFailed | TreeChanged>
}

/**
 * The Review Target of a run: it freezes the target as commits, opens them as
 * detached worktrees so no Step touches the developer's checkout, and checks
 * that a Domain-specific Agent left a worktree's tracked files alone.
 */
export class ReviewTarget extends Context.Service<
  ReviewTarget,
  ReviewTargetShape
>()('operator/modules/review-target/ReviewTarget') {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([Git.layer, GitHub.layer])
  )
  static readonly filesOf = filesOf
}

export {
  BaseNotFound,
  NoDefaultBase,
  NoMergeBase,
  TreeChanged,
} from './errors.ts'
export type {SnapshotInput, WorktreesInput} from './make.ts'
export {Snapshot, Target, Worktrees} from './schemas.ts'
