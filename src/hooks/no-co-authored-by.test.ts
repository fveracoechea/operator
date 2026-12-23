import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Hook, HookEvent} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'
import {NoCoAuthoredBy} from './no-co-authored-by.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEvent))

const TRAILER = 'Co-authored-by: Claude <noreply@anthropic.com>'

/**
 * The answer for `command` in a project that Claude Code names, which holds
 * `message.txt` with a trailer.
 */
async function answer(command: string) {
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, ShellCommands.layer),
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      yield* Files.writeText({
        path: `${root}/message.txt`,
        text: `fix: x\n\n${TRAILER}\n`,
      })
      const stdin = yield* encodeEvent({
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: {command},
      })
      const hooks = yield* Hook
      yield* hooks
        .run({hook: NoCoAuthoredBy, stdin})
        .pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({CLAUDE_PROJECT_DIR: root})
          )
        )
      return yield* TestConsole.logLines
    }),
  })
}

describe('no-co-authored-by', () => {
  test.each([
    `git commit -m "fix: x" -m "${TRAILER}"`,
    `git commit -m "$(cat <<'EOF'\nfix: x\n\n${TRAILER}\nEOF\n)"`,
    'git commit -F message.txt',
  ])('denies %j, saying to remove the trailer', async command => {
    const [line] = await answer(command)
    expect(String(line)).toContain('"permissionDecision":"deny"')
    expect(String(line)).toContain('Remove every Co-authored-by line')
  })

  test('allows a commit with no trailer', async () => {
    expect(await answer('git commit -m "fix: x"')).toEqual([])
  })
})
