import type {CommitInput} from './co-authored-by.ts'
import type {BunTestInput} from './make.ts'
import type {Effect, Option} from 'effect'

import {Context, Layer} from 'effect'

import {Project} from '../project/main.ts'
import {make} from './make.ts'

/**
 * Each Policy answers one command with the reason to deny it, which names
 * what to run instead, or with none to allow it.
 */
export interface ShellCommandsShape {
  readonly prettier: (command: string) => Effect.Effect<Option.Option<string>>
  readonly packageManager: (
    command: string
  ) => Effect.Effect<Option.Option<string>>
  readonly bunTest: (
    input: BunTestInput
  ) => Effect.Effect<Option.Option<string>>
  readonly coAuthoredBy: (
    input: CommitInput
  ) => Effect.Effect<Option.Option<string>>
  readonly bunTestRoots: (script: string) => Effect.Effect<readonly string[]>
}

/** The Policies over a shell command an agent is about to run. */
export class ShellCommands extends Context.Service<
  ShellCommands,
  ShellCommandsShape
>()('operator/modules/shell-commands/ShellCommands') {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(Layer.provide(Project.layer))
}

export type {CommitInput} from './co-authored-by.ts'
export type {BunTestInput} from './make.ts'
