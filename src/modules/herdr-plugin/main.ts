import type {HerdrFailed, PluginConflict} from './errors.ts'
import type {LinkInput} from './make.ts'
import type {Linked} from './schemas.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {WorktreePreparation} from '../worktree-preparation/main.ts'
import {make} from './make.ts'

/**
 * `event` prepares the worktree a `worktree.created` hook names and never
 * fails, saying on stderr why it did nothing, and `link` links the manifest
 * beside this file unless another folder holds its id and `replace` is false.
 */
export interface HerdrPluginShape {
  readonly event: Effect.Effect<void>
  readonly link: (
    input: LinkInput
  ) => Effect.Effect<Linked, HerdrFailed | PluginConflict>
}

export class HerdrPlugin extends Context.Service<
  HerdrPlugin,
  HerdrPluginShape
>()('operator/modules/herdr-plugin/HerdrPlugin') {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide(WorktreePreparation.layer)
  )
}

export {HerdrFailed, PluginConflict} from './errors.ts'
export type {LinkInput} from './make.ts'
export {Linked} from './schemas.ts'
