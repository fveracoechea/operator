import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'
import type {StructureError} from '../modules/structure/main.ts'

import {Effect} from 'effect'

import {Hook} from '../modules/hook/main.ts'
import {Structure} from '../modules/structure/main.ts'

export const StructureHook = {
  name: 'structure',
  summary:
    'Report the structure findings for the file an edit tool touched: a test with no unit, a tool config, a stylesheet.',
  wiring: [
    {event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|NotebookEdit'},
  ],
  run: Effect.fn('StructureHook.run')(function* (event: HookEvent) {
    const hook = yield* Hook
    const structure = yield* Structure
    return yield* hook.afterEdit({event, check: structure.check})
  }),
} satisfies HookDefinition<StructureError, Hook | Structure>
