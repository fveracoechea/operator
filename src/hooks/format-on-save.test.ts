import type {FormatInput} from '../modules/formatting/main.ts'
import type {HookEvent} from '../modules/hook/main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {FormatResult, Formatting} from '../modules/formatting/main.ts'
import {Hook, HookEvent as HookEventSchema} from '../modules/hook/main.ts'
import {FormatOnSave} from './format-on-save.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEventSchema))

interface Printed {
  readonly formatted: readonly FormatInput[]
  readonly stdout: readonly unknown[]
  readonly stderr: readonly unknown[]
}

interface PrintedInput {
  readonly event: HookEvent
  readonly results: readonly FormatResult[]
}

/** What the Hook prints and asks `Formatting` for, in project `/project`. */
async function printed(input: PrintedInput): Promise<Printed> {
  const {event, results} = input
  const formatted: FormatInput[] = []
  return EffectTest.run({
    layer: Layer.mergeAll(
      Hook.layer,
      Layer.mock(Formatting, {
        format: request => {
          formatted.push(request)
          return Effect.succeed(results)
        },
      })
    ),
    effect: Effect.gen(function* () {
      const stdin = yield* encodeEvent(event)
      const hooks = yield* Hook
      yield* hooks
        .run({hook: FormatOnSave, stdin})
        .pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({CLAUDE_PROJECT_DIR: '/project'})
          )
        )
      return {
        formatted,
        stdout: yield* TestConsole.logLines,
        stderr: yield* TestConsole.errorLines,
      }
    }),
  })
}

function written(tool = 'Write'): HookEvent {
  return {
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    tool_name: tool,
    tool_input: {file_path: '/project/a.ts'},
  }
}

describe('format-on-save', () => {
  test('formats the edited file and says nothing when oxfmt is clean', async () => {
    expect(await printed({event: written(), results: []})).toEqual({
      formatted: [{root: '/project', paths: ['/project/a.ts']}],
      stdout: [],
      stderr: [],
    })
  })

  test('hands a failed run to the agent as context', async () => {
    const {stdout} = await printed({
      event: written('Edit'),
      results: [FormatResult.cases.Failed.make({message: 'x Unexpected'})],
    })
    expect(stdout).toEqual([
      '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"x Unexpected"}}',
    ])
  })

  test('reports a skipped run on stderr only', async () => {
    const {stdout, stderr} = await printed({
      event: written(),
      results: [FormatResult.cases.Skipped.make({message: 'no oxfmt'})],
    })
    expect({stdout, stderr}).toEqual({
      stdout: [],
      stderr: ['format-on-save: no oxfmt'],
    })
  })

  test.each([
    ['a tool that edits no file', written('Bash')],
    ['an event before the edit', {...written(), hook_event_name: 'PreToolUse'}],
    ['an edit with an empty path', {...written(), tool_input: {file_path: ''}}],
  ])('ignores %s', async (_case, event) => {
    expect(await printed({event, results: []})).toEqual({
      formatted: [],
      stdout: [],
      stderr: [],
    })
  })
})
