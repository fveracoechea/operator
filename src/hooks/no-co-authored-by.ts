import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Decision, Hook} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'

export const NoCoAuthoredBy = {
  name: 'no-co-authored-by',
  summary:
    'Deny a `git commit` whose message carries a Co-authored-by trailer.',
  wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
  run: Effect.fn('NoCoAuthoredBy.run')(function* (event: HookEvent) {
    const command = event.tool_input?.command
    if (command === undefined) return Option.none<Decision>()
    const hook = yield* Hook
    const shell = yield* ShellCommands
    const root = yield* hook.projectRoot
    const reason = yield* shell.coAuthoredBy({command, root})
    return Option.map(reason, denied =>
      Decision.cases.Deny.make({reason: denied})
    )
  }),
} satisfies HookDefinition<never, Hook | ShellCommands>
