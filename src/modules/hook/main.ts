import type {AfterEditInput, RunInput} from './make.ts'
import type {Decision, HookEvent, HookEventName} from './schemas.ts'
import type {Effect, Option} from 'effect'

import {Context, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {make} from './make.ts'
import {Directory} from './settings.ts'

export interface Wiring {
  readonly event: HookEventName
  readonly matcher?: string
}

/**
 * A Hook file's one export: what `claude-hooks` lists and wires, and its answer
 * to one event.
 */
export interface HookDefinition<E = never, R = never> {
  readonly name: string
  readonly summary: string
  readonly wiring: readonly Wiring[]
  readonly run: (
    event: HookEvent
  ) => Effect.Effect<Option.Option<Decision>, E, R>
}

/**
 * `run` answers for one Hook on stdout and stderr, `projectRoot` falls back
 * from Claude Code's folder to the git checkout, then the folder, `afterEdit`
 * answers an edit with the findings of the files it touched, and `grant`,
 * `granted` and `revoke` keep the `adr` skill's grant to one session.
 */
export interface HookShape {
  readonly run: <E, R>(input: RunInput<E, R>) => Effect.Effect<void, never, R>
  readonly projectRoot: Effect.Effect<string>
  readonly afterEdit: <E, R>(
    input: AfterEditInput<E, R>
  ) => Effect.Effect<Option.Option<Decision>, E, R>
  readonly grant: (session: string) => Effect.Effect<void>
  readonly granted: (session: string) => Effect.Effect<boolean>
  readonly revoke: (session: string) => Effect.Effect<void>
}

/**
 * The protocol between Claude Code and a Hook, read on stdin and answered on
 * stdout.
 */
export class Hook extends Context.Service<Hook, HookShape>()(
  'operator/modules/hook/Hook'
) {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide(Git.layer)
  )
  static readonly Directory = Directory
}

export type {AfterEditInput, EditedFiles, RunInput} from './make.ts'
export {Decision, HookEvent, HookEventName, HookOutput} from './schemas.ts'
