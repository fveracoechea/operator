import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {Console, Effect, Match, Option} from 'effect'

import {EditedPaths} from '../modules/edited-paths/main.ts'
import {Formatting} from '../modules/formatting/main.ts'
import {Decision, Hook} from '../modules/hook/main.ts'

export const FormatOnSave = {
  name: 'format-on-save',
  summary: 'Run the project formatter on the file an edit tool touched.',
  wiring: [
    {event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|NotebookEdit'},
  ],
  run: Effect.fn('FormatOnSave.run')(function* (event: HookEvent) {
    if (event.hook_event_name !== 'PostToolUse') return Option.none<Decision>()
    const paths = EditedPaths.claudeCode(event)
    if (paths.length === 0) return Option.none<Decision>()
    const hook = yield* Hook
    const formatting = yield* Formatting
    const root = yield* hook.projectRoot
    const [result] = yield* formatting.format({root, paths})
    if (result === undefined) return Option.none<Decision>()
    return yield* Match.valueTags(result, {
      Skipped: ({message}) =>
        Console.error(`format-on-save: ${message}`).pipe(
          Effect.as(Option.none<Decision>())
        ),
      Failed: ({message}) =>
        Effect.succeedSome(Decision.cases.Context.make({context: message})),
    })
  }),
} satisfies HookDefinition<never, Hook | Formatting>
