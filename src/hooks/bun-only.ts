import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Decision} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'

export const BunOnly = {
  name: 'bun-only',
  summary: 'Deny a Bash command that runs npm, npx, pnpm, yarn or corepack.',
  wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
  run: Effect.fn('BunOnly.run')(function* (event: HookEvent) {
    const command = event.tool_input?.command
    if (command === undefined) return Option.none<Decision>()
    const shell = yield* ShellCommands
    const reason = yield* shell.packageManager(command)
    return Option.map(reason, denied =>
      Decision.cases.Deny.make({reason: denied})
    )
  }),
} satisfies HookDefinition<never, ShellCommands>
