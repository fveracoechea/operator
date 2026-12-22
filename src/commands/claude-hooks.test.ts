import type {HookDefinition, HookEvent} from '../modules/hook/main.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option, Runtime, Schema, Stdio, Stream} from 'effect'
import {TestConsole} from 'effect/testing'

import {run, stdout} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Decision, Hook, HookOutput} from '../modules/hook/main.ts'
import {claudeHooks} from './claude-hooks.ts'

const DenyBash = {
  name: 'deny-bash',
  summary: 'Deny every Bash command.',
  wiring: [
    {event: 'PreToolUse', matcher: 'Bash'},
    {event: 'PreToolUse', matcher: 'Write'},
    {event: 'SessionEnd'},
  ],
  run: (event: HookEvent) =>
    Effect.succeedSome(
      Decision.cases.Deny.make({reason: `no ${event.tool_name ?? 'tool'}`})
    ),
} satisfies HookDefinition

const Quiet = {
  name: 'quiet',
  summary: 'Say nothing.',
  wiring: [{event: 'PostToolUse'}],
  run: () => Effect.succeed(Option.none<Decision>()),
} satisfies HookDefinition

const decodeOutput = Schema.decodeEffect(Schema.fromJsonString(HookOutput))

const command = claudeHooks({hooks: [DenyBash, Quiet]})

function withStdin(text: string) {
  return Layer.mergeAll(
    Hook.layer,
    BunServices.layer,
    Stdio.layerTest({
      stdin: Stream.make(new TextEncoder().encode(text)),
    })
  )
}

function operator(argv: readonly string[]) {
  return run({command, argv})
}

const exitCode = Effect.fn('ClaudeHooksCommandTest.exitCode')(function* (
  argv: readonly string[]
) {
  return yield* Effect.match(operator(argv), {
    onFailure: error => Runtime.getErrorExitCode(error),
    onSuccess: () => 0,
  })
})

describe('operator claude-hooks list', () => {
  test('prints each Hook in order, with the settings.json fragment that runs it through the pinned package', async () =>
    EffectTest.run({
      layer: withStdin(''),
      effect: Effect.gen(function* () {
        const version = yield* PackageRoot.version
        const launcher = `bunx @fveracoechea/operator@${version} claude-hooks`
        yield* operator(['list'])
        const text = yield* stdout()
        expect(text).toBe(
          [
            'deny-bash',
            '  Deny every Bash command.',
            '{',
            '  "hooks": {',
            '    "PreToolUse": [',
            '      {',
            '        "matcher": "Bash",',
            '        "hooks": [',
            '          {',
            '            "type": "command",',
            `            "command": "${launcher} deny-bash"`,
            '          }',
            '        ]',
            '      },',
            '      {',
            '        "matcher": "Write",',
            '        "hooks": [',
            '          {',
            '            "type": "command",',
            `            "command": "${launcher} deny-bash"`,
            '          }',
            '        ]',
            '      }',
            '    ],',
            '    "SessionEnd": [',
            '      {',
            '        "hooks": [',
            '          {',
            '            "type": "command",',
            `            "command": "${launcher} deny-bash"`,
            '          }',
            '        ]',
            '      }',
            '    ]',
            '  }',
            '}',
            '',
            'quiet',
            '  Say nothing.',
            '{',
            '  "hooks": {',
            '    "PostToolUse": [',
            '      {',
            '        "hooks": [',
            '          {',
            '            "type": "command",',
            `            "command": "${launcher} quiet"`,
            '          }',
            '        ]',
            '      }',
            '    ]',
            '  }',
            '}',
            '',
            '',
          ].join('\n')
        )
      }),
    }))
})

describe('operator claude-hooks --help', () => {
  test('names the Command and its argument, and lists every Hook it runs', async () =>
    EffectTest.run({
      layer: withStdin(''),
      effect: Effect.gen(function* () {
        yield* operator(['--help'])
        const text = yield* stdout()
        expect(text).toContain('claude-hooks [flags] <hook>')
        expect(text).toContain('One of: list, deny-bash, quiet')
      }),
    }))
})

describe('operator claude-hooks <hook>', () => {
  test('answers the event on stdin with the Hook decision on stdout, and succeeds', async () =>
    EffectTest.run({
      layer: withStdin(
        '{"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "ls"}}'
      ),
      effect: Effect.gen(function* () {
        yield* operator(['deny-bash'])
        const lines = yield* TestConsole.logLines
        const outputs = yield* Effect.forEach(
          lines,
          line => decodeOutput(String(line)),
          {concurrency: 1}
        )
        expect(outputs).toEqual([
          {
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: 'no Bash',
            },
          },
        ])
      }),
    }))

  test('an allow prints nothing, and succeeds', async () =>
    EffectTest.run({
      layer: withStdin(
        '{"hook_event_name": "PostToolUse", "tool_name": "Write"}'
      ),
      effect: Effect.gen(function* () {
        yield* operator(['quiet'])
        const out = yield* TestConsole.logLines
        const err = yield* TestConsole.errorLines
        expect(out).toEqual([])
        expect(err).toEqual([])
      }),
    }))

  test('stdin that is not a hook event allows, with one line on stderr', async () =>
    EffectTest.run({
      layer: withStdin(''),
      effect: Effect.gen(function* () {
        yield* operator(['deny-bash'])
        const out = yield* TestConsole.logLines
        const err = yield* TestConsole.errorLines
        expect(out).toEqual([])
        expect(err).toEqual(['deny-bash: stdin is not a hook event, allowing'])
      }),
    }))

  test.each([
    ['an unknown Hook', ['deny-eslint']],
    ['no Hook', []],
  ])('%s is a usage error, and exits 1', async (_, argv) =>
    EffectTest.run({
      layer: withStdin('{}'),
      effect: Effect.gen(function* () {
        const code = yield* exitCode(argv)
        expect(code).toBe(1)
      }),
    })
  )
})
