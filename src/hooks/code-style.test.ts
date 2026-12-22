import type {HookEvent} from '../modules/hook/main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Check} from '../modules/check/main.ts'
import {CodeStyle} from '../modules/code-style/main.ts'
import {Hook, HookEvent as HookEventSchema} from '../modules/hook/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'
import {CodeStyleHook} from './code-style.ts'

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
  readonly events: readonly ((root: string) => HookEvent)[]
}

/**
 * What the Hook prints for each event in turn, beside the lines a whole-project
 * run gives.
 */
async function printed(input: PrintedInput): Promise<Printed> {
  const {files, events} = input
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, CodeStyle.layer),
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      for (const [path, text] of Object.entries(files))
        yield* Files.writeText({path: `${root}/${path}`, text})
      const hooks = yield* Hook
      for (const event of events) {
        const stdin = yield* encodeEvent(event(root))
        yield* hooks
          .run({hook: CodeStyleHook, stdin})
          .pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromUnknown({CLAUDE_PROJECT_DIR: root})
            )
          )
      }
      const codeStyle = yield* CodeStyle
      const whole = yield* codeStyle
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

describe('the code-style Hook', () => {
  test('an edit that breaks a rule reaches the agent as context', async () => {
    const {contexts} = await printed({
      files: {'CODE_STYLE.md': 'Load `/nope`.\n'},
      events: [edited('CODE_STYLE.md')],
    })
    expect(contexts).toEqual([
      expect.stringMatching(
        /^CODE_STYLE\.md:1: skill-exists: No skill `nope` is installed/u
      ),
    ])
  })

  test('gives the line the whole run gives for the same file', async () => {
    const {contexts, wholeRun} = await printed({
      files: {
        'CODE_STYLE.md': '# Code style\n',
        'docs/code-style/a.md': 'Load `/nope`.\n',
      },
      events: [edited('docs/code-style/a.md', 'Edit')],
    })
    expect(wholeRun).toStartWith('docs/code-style/a.md:1: skill-exists: ')
    expect(contexts).toEqual([wholeRun])
  })

  test('a clean edit adds nothing', async () => {
    const {contexts, stderr} = await printed({
      files: {'CODE_STYLE.md': '# Code style\n'},
      events: [edited('CODE_STYLE.md')],
    })
    expect({contexts, stderr}).toEqual({contexts: [], stderr: []})
  })

  test('checks only the touched path, not the rest of the project', async () => {
    const {contexts} = await printed({
      files: {
        'CODE_STYLE.md': 'Load `/nope`.\n',
        'docs/code-style/a.md': '# Clean\n',
      },
      events: [edited('docs/code-style/a.md')],
    })
    expect(contexts).toEqual([])
  })

  test('with a ./ router or topics setting, the Hook gives the whole-run lines', async () => {
    const {contexts, wholeRun} = await printed({
      files: {
        'package.json':
          '{"operator": {"codeStyle": {"router": "./CODE_STYLE.md", "topics": "./docs/code-style"}}}',
        'CODE_STYLE.md': 'Load `/nope`.\n',
        'docs/code-style/a.md': 'Load `/nope`.\n',
      },
      events: [edited('CODE_STYLE.md'), edited('docs/code-style/a.md')],
    })
    const lines = wholeRun.split(/(?<=\n)/u)
    expect(lines.map(line => /^\S+: skill-exists: /u.exec(line)?.[0])).toEqual([
      'CODE_STYLE.md:1: skill-exists: ',
      'docs/code-style/a.md:1: skill-exists: ',
    ])
    expect(contexts).toEqual(lines)
  })

  test.each([
    ['another tool', edited('CODE_STYLE.md', 'Read')],
    [
      'an event before the edit',
      (root: string): HookEvent => ({
        ...edited('CODE_STYLE.md')(root),
        hook_event_name: 'PreToolUse',
      }),
    ],
  ])('ignores %s', async (_case, event) => {
    const {contexts, stderr} = await printed({
      files: {'CODE_STYLE.md': 'Load `/nope`.\n'},
      events: [event],
    })
    expect({contexts, stderr}).toEqual({contexts: [], stderr: []})
  })

  test('bad settings allow the edit, with one line on stderr', async () => {
    const {contexts, stderr} = await printed({
      files: {
        'package.json': '{"operator": {"codeStyle": {"ignore": "x"}}}',
        'CODE_STYLE.md': 'Load `/nope`.\n',
      },
      events: [edited('CODE_STYLE.md')],
    })
    expect(contexts).toEqual([])
    expect(stderr).toEqual([
      expect.stringMatching(/^code-style: could not run, allowing: /u),
    ])
  })
})
