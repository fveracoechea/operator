import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'
import type {InvalidSettings} from '../modules/project/main.ts'

import {Effect} from 'effect'

import {CodeStyle} from '../modules/code-style/main.ts'
import {Hook} from '../modules/hook/main.ts'

export const CodeStyleHook = {
  name: 'code-style',
  summary:
    'Report the code-style findings for the router or topic file an edit tool touched.',
  wiring: [
    {event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|NotebookEdit'},
  ],
  run: Effect.fn('CodeStyleHook.run')(function* (event: HookEvent) {
    const hook = yield* Hook
    const codeStyle = yield* CodeStyle
    return yield* hook.afterEdit({event, check: codeStyle.check})
  }),
} satisfies HookDefinition<InvalidSettings, Hook | CodeStyle>
