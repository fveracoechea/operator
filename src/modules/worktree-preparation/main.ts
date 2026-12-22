import type {PreparationFailed} from './errors.ts'
import type {PrepareInput} from './make.ts'
import type {Preparation} from './schemas.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {make} from './make.ts'

/**
 * `prepare` readies a new linked worktree from the checkout that controls it:
 * it copies each env file git ignores there that the worktree lacks, never
 * replacing one, then runs `bun install --frozen-lockfile` when the worktree
 * has a `bun.lock`.
 */
export interface WorktreePreparationShape {
  readonly prepare: (
    input: PrepareInput
  ) => Effect.Effect<Preparation, PreparationFailed>
}

export class WorktreePreparation extends Context.Service<
  WorktreePreparation,
  WorktreePreparationShape
>()('operator/modules/worktree-preparation/WorktreePreparation') {
  static readonly layer = Layer.effect(this, make)
}

export {PreparationFailed} from './errors.ts'
export type {PrepareInput} from './make.ts'
export {Preparation} from './schemas.ts'
