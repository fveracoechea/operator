import type {HookEvent} from '../modules/hook/main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Check} from '../modules/check/main.ts'
import {Hook, HookEvent as HookEventSchema} from '../modules/hook/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'
import {Structure} from '../modules/structure/main.ts'
import {StructureHook} from './structure.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEventSchema))

const decodeContext = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      hookSpecificOutput: Schema.Struct({
        hookEventName: Schema.Literal('PostToolUse'),
        additionalContext: Schema.String,
      }),
    })
  )
)

interface Printed {
  readonly contexts: readonly string[]
  readonly stderr: readonly unknown[]
  readonly wholeRun: string
}

interface PrintedInput {
  readonly files: Readonly<Record<string, string>>
  readonly event: (root: string) => HookEvent
}

/**
 * What the Hook prints for one event, beside the lines a whole-project run
 * gives.
 */
async function printed(input: PrintedInput): Promise<Printed> {
  const {files, event} = input
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, Structure.layer),
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      for (const [path, text] of Object.entries(files))
        yield* Files.writeText({path: `${root}/${path}`, text})
      const stdin = yield* encodeEvent(event(root))
      const hooks = yield* Hook
      yield* hooks
        .run({hook: StructureHook, stdin})
        .pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({CLAUDE_PROJECT_DIR: root})
          )
        )
      const structure = yield* Structure
      const whole = yield* structure
        .check({root: ProjectRoot.make(root)})
        .pipe(Effect.orElseSucceed(() => []))
      const lines = yield* TestConsole.logLines
      const outputs = yield* Effect.forEach(
        lines,
        line => decodeContext(line),
        {
          concurrency: 1,
        }
      )
      return {
        contexts: outputs.map(
          output => output.hookSpecificOutput.additionalContext
        ),
        stderr: yield* TestConsole.errorLines,
        wholeRun: Check.lines(whole),
      }
    }),
  })
}

function edited(path: string, tool = 'Write') {
  return (root: string): HookEvent => ({
    hook_event_name: 'PostToolUse',
    session_id: 's1',
    tool_name: tool,
    tool_input: {file_path: `${root}/${path}`},
  })
}

describe('the structure Hook', () => {
  test('an edit that breaks a rule reaches the agent as context, the same line the whole run gives', async () => {
    const {contexts, stderr, wholeRun} = await printed({
      files: {'src/styles.css': '.card {\n}\n'},
      event: edited('src/styles.css', 'Edit'),
    })
    expect(wholeRun).toStartWith('src/styles.css:1: stylesheet-class-reason: ')
    expect({contexts, stderr}).toEqual({contexts: [wholeRun], stderr: []})
  })

  test('a clean edit adds nothing', async () => {
    const {contexts, stderr} = await printed({
      files: {'src/a.ts': '', 'src/lib/a.test.ts': ''},
      event: edited('src/a.ts'),
    })
    expect({contexts, stderr}).toEqual({contexts: [], stderr: []})
  })

  test('checks only the touched path, not the rest of the project', async () => {
    const {contexts, wholeRun} = await printed({
      files: {'src/lib/tests/a.test.ts': '', 'src/lib/b.ts': ''},
      event: edited('src/lib/b.ts'),
    })
    expect(wholeRun).not.toBe('')
    expect(contexts).toEqual([])
  })

  test.each([
    '.claude/worktrees/w/src/lib/tests/a.test.ts',
    'node_modules/pkg/tests/a.test.ts',
  ])('skips %s, which the whole run never walks', async path => {
    const {contexts, wholeRun} = await printed({
      files: {[path]: ''},
      event: edited(path),
    })
    expect({contexts, wholeRun}).toEqual({contexts: [], wholeRun: ''})
  })

  test.each([
    ['another tool', edited('src/lib/tests/a.test.ts', 'Read')],
    [
      'an event before the edit',
      (root: string): HookEvent => ({
        ...edited('src/lib/tests/a.test.ts')(root),
        hook_event_name: 'PreToolUse',
      }),
    ],
  ])('ignores %s', async (_case, event) => {
    const {contexts, stderr} = await printed({
      files: {'src/lib/tests/a.test.ts': ''},
      event,
    })
    expect({contexts, stderr}).toEqual({contexts: [], stderr: []})
  })

  test('bad settings allow the edit, with one line on stderr', async () => {
    const {contexts, stderr} = await printed({
      files: {
        'package.json': '{"operator": {"structure": {"exempt": "x"}}}',
        'src/lib/tests/a.test.ts': '',
      },
      event: edited('src/lib/tests/a.test.ts'),
    })
    expect(contexts).toEqual([])
    expect(stderr).toEqual([
      expect.stringMatching(/^structure: could not run, allowing: /u),
    ])
  })
})
