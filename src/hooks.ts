import type {HookDefinition} from './modules/hook/main.ts'

import {BunRuntime, BunServices} from '@effect/platform-bun'
import {Cause, Effect, Layer, Logger, Runtime} from 'effect'
import {Command} from 'effect/cli'

import {claudeHooks} from './commands/claude-hooks.ts'
import {AdrGate} from './hooks/adr-gate.ts'
import {BlockPrettier} from './hooks/block-prettier.ts'
import {BunOnly} from './hooks/bun-only.ts'
import {BunRunTest} from './hooks/bun-run-test.ts'
import {CodeStyleHook} from './hooks/code-style.ts'
import {FormatOnSave} from './hooks/format-on-save.ts'
import {NoCoAuthoredBy} from './hooks/no-co-authored-by.ts'
import {StructureHook} from './hooks/structure.ts'
import {PackageRoot} from './lib/package-root.ts'
import {Adr} from './modules/adr/main.ts'
import {CodeStyle} from './modules/code-style/main.ts'
import {Formatting} from './modules/formatting/main.ts'
import {Hook} from './modules/hook/main.ts'
import {ShellCommands} from './modules/shell-commands/main.ts'
import {Structure} from './modules/structure/main.ts'

type HookServices =
  | Hook
  | ShellCommands
  | Adr
  | Formatting
  | Structure
  | CodeStyle

/**
 * Every Hook `operator claude-hooks` runs, in the order `list` prints them, so
 * a new Hook is added in this file and nowhere else.
 */
export const hooks: readonly HookDefinition<unknown, HookServices>[] = [
  BlockPrettier,
  BunOnly,
  BunRunTest,
  NoCoAuthoredBy,
  AdrGate,
  FormatOnSave,
  StructureHook,
  CodeStyleHook,
]

const HooksLayer = Layer.mergeAll(
  Hook.layer,
  ShellCommands.layer,
  Adr.layer,
  Formatting.layer,
  Structure.layer,
  CodeStyle.layer,
  Layer.succeed(Logger.LogToStderr, true),
  BunServices.layer
)

const operator = Command.make('operator').pipe(
  Command.withSubcommands([claudeHooks({hooks})])
)

/** As `src/cli.ts` reports a failure: on stderr, never on a Hook's stdout. */
function report(cause: Cause.Cause<unknown>) {
  if (Cause.hasInterruptsOnly(cause)) return Effect.void
  if (!cause.pipe(Cause.squash, Runtime.getErrorReported)) return Effect.void
  return Effect.logError(cause).pipe(
    Effect.provideService(Logger.LogToStderr, true)
  )
}

/** Whether `name` is a Hook, which this entry runs with no other Command loaded. */
export function isHook(name: string) {
  return hooks.some(hook => hook.name === name)
}

/** Runs `operator claude-hooks <name>` on the event on stdin. */
export function runHook(name: string) {
  const main = Effect.gen(function* () {
    const version = yield* PackageRoot.version
    return yield* Command.runWith(operator, {version})(['claude-hooks', name])
  })
  main.pipe(
    Effect.tapCause(report),
    Effect.provide(HooksLayer.pipe(Layer.tapCause(report))),
    BunRuntime.runMain({disableErrorReporting: true})
  )
}
