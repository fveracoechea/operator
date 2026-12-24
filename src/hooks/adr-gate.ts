import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Adr} from '../modules/adr/main.ts'
import {EditedPaths} from '../modules/edited-paths/main.ts'
import {Decision, Hook} from '../modules/hook/main.ts'

const allow = Option.none<Decision>()

const checkEdit = Effect.fn('AdrGate.checkEdit')(function* (event: HookEvent) {
  const paths = EditedPaths.claudeCode(event)
  if (paths.length === 0) return allow
  const hook = yield* Hook
  const granted = yield* hook.granted(event.session_id ?? '')
  if (granted) return allow
  const adr = yield* Adr
  const root = yield* hook.projectRoot
  const reason = yield* adr.gate({root, paths})
  return Option.map(reason, denied =>
    Decision.cases.Deny.make({reason: denied})
  )
})

export const AdrGate = {
  name: 'adr-gate',
  summary:
    'Deny an edit under docs/adr until the domain-modeling skill succeeds this session.',
  wiring: [
    {event: 'PreToolUse', matcher: 'Write|Edit|MultiEdit|NotebookEdit'},
    {event: 'PostToolUse', matcher: 'Skill'},
    {event: 'SessionEnd'},
  ],
  run: Effect.fn('AdrGate.run')(function* (event: HookEvent) {
    const session = event.session_id ?? ''
    if (event.hook_event_name === 'SessionEnd') {
      const hook = yield* Hook
      yield* hook.revoke(session)
    }
    if (event.hook_event_name === 'PreToolUse') return yield* checkEdit(event)
    if (
      event.hook_event_name === 'PostToolUse' &&
      event.tool_name === 'Skill'
    ) {
      const skill = event.tool_input?.skill ?? event.tool_input?.name
      if (skill !== Adr.skill) return allow
      const hook = yield* Hook
      yield* hook.grant(session)
    }
    return allow
  }),
} satisfies HookDefinition<never, Hook | Adr>
