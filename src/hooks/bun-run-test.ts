import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Decision, Hook} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'

export const BunRunTest = {
  name: 'bun-run-test',
  summary: "Deny a bare `bun test`, which skips the project's own test script.",
  wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
  run: Effect.fn('BunRunTest.run')(function* (event: HookEvent) {
    const command = event.tool_input?.command
    if (command === undefined) return Option.none<Decision>()
    const hook = yield* Hook
    const shell = yield* ShellCommands
    const root = yield* hook.projectRoot
    const reason = yield* shell.bunTest({command, root})
    return Option.map(reason, denied =>
      Decision.cases.Deny.make({reason: denied})
    )
  }),
} satisfies HookDefinition<never, Hook | ShellCommands>
