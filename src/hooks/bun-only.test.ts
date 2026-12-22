import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Hook, HookEvent} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'
import {BunOnly} from './bun-only.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEvent))

async function answer(command: string) {
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, ShellCommands.layer),
    effect: Effect.gen(function* () {
      const stdin = yield* encodeEvent({
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: {command},
      })
      const hooks = yield* Hook
      yield* hooks.run({hook: BunOnly, stdin})
      return yield* TestConsole.logLines
    }),
  })
}

describe('bun-only', () => {
  test('denies a Node package manager, naming it', async () => {
    const [line] = await answer('npm install')
    expect(String(line)).toContain('"permissionDecision":"deny"')
    expect(String(line)).toContain('`npm` is not installed')
  })

  test('allows bunx', async () => {
    expect(await answer('bunx oxfmt --check .')).toEqual([])
  })
})
