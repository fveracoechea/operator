import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Option, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Hook, HookEvent} from '../modules/hook/main.ts'
import {ShellCommands} from '../modules/shell-commands/main.ts'
import {BunRunTest} from './bun-run-test.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEvent))

interface AnswerInput {
  readonly command: string
  readonly manifest: Option.Option<string>
}

/** The answer for a project that Claude Code names, holding this `package.json`. */
async function answer(input: AnswerInput) {
  const {command, manifest} = input
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, ShellCommands.layer),
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      if (Option.isSome(manifest))
        yield* Files.writeText({
          path: `${root}/package.json`,
          text: manifest.value,
        })
      const stdin = yield* encodeEvent({
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: {command},
      })
      const hooks = yield* Hook
      yield* hooks
        .run({hook: BunRunTest, stdin})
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

const TEST_SCRIPT = Option.some('{"scripts": {"test": "bun test --isolate"}}')

describe('bun-run-test', () => {
  test("denies a bare bun test, naming the project's test script", async () => {
    const [line] = await answer({command: 'bun test', manifest: TEST_SCRIPT})
    expect(String(line)).toContain('"permissionDecision":"deny"')
    expect(String(line)).toContain('bun test --isolate')
  })

  test('allows bun run test', async () => {
    expect(
      await answer({command: 'bun run test', manifest: TEST_SCRIPT})
    ).toEqual([])
  })

  test('allows a bare bun test in a project with no test script', async () => {
    expect(
      await answer({command: 'bun test', manifest: Option.some('{}')})
    ).toEqual([])
  })
})
