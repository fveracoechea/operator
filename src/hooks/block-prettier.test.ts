import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Hook, HookEvent} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'
import {BlockPrettier} from './block-prettier.ts'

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
      yield* hooks.run({hook: BlockPrettier, stdin})
      return yield* TestConsole.logLines
    }),
  })
}

describe('block-prettier', () => {
  test('denies a command whose program is Prettier', async () => {
    const [line] = await answer('npx prettier --write .')
    expect(String(line)).toContain('"permissionDecision":"deny"')
    expect(String(line)).toContain('bun run fmt')
  })

  test('allows prose that mentions Prettier', async () => {
    expect(await answer('git commit -m "drop prettier"')).toEqual([])
  })
})
