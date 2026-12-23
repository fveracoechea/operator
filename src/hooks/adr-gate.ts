import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Effect, Option} from 'effect'

import {Adr} from '../modules/adr/main.ts'
import {EditedPaths} from '../modules/edited-paths/main.ts'
import {Decision, Hook} from '../modules/hook/main.ts'

const allow = Option.none<Decision>()

const decide = Effect.fn('AdrGate.decide')(function* (event: HookEvent) {
  const hook = yield* Hook
  const session = event.session_id ?? ''
  if (event.tool_name === 'Skill') {
    const skill = event.tool_input?.skill ?? event.tool_input?.name
    if (skill === Adr.skill) yield* hook.grant(session)
    return allow
  }
  const paths = EditedPaths.claudeCode(event)
  const granted = yield* hook.granted(session)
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
  summary: 'Deny an edit under docs/adr unless the adr skill ran this session.',
  wiring: [
    {event: 'PreToolUse', matcher: 'Skill|Write|Edit|MultiEdit|NotebookEdit'},
    {event: 'SessionEnd'},
  ],
  run: Effect.fn('AdrGate.run')(function* (event: HookEvent) {
    if (event.hook_event_name === 'SessionEnd') {
      const hook = yield* Hook
      yield* hook.revoke(event.session_id ?? '')
      return allow
    }
    if (event.hook_event_name !== 'PreToolUse') return allow
    return yield* decide(event)
  }),
} satisfies HookDefinition<never, Hook | Adr>
