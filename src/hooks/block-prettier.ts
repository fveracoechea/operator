import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Decision} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'

export const BlockPrettier = {
  name: 'block-prettier',
  summary: 'Deny a Bash command whose program is Prettier.',
  wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
  run: Effect.fn('BlockPrettier.run')(function* (event: HookEvent) {
    const command = event.tool_input?.command
    if (command === undefined) return Option.none<Decision>()
    const shell = yield* ShellCommands
    const reason = yield* shell.prettier(command)
    return Option.map(reason, denied =>
      Decision.cases.Deny.make({reason: denied})
    )
  }),
} satisfies HookDefinition<never, ShellCommands>
