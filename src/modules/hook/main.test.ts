import type {AfterEditInput, HookDefinition, HookEvent} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Option, Ref} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {GitFailed} from '../git/main.ts'
import {Decision, Hook} from './main.ts'

/** A Hook that answers every event with the same decision, or fails. */
function hookAnswering(
  answer: Effect.Effect<Option.Option<Decision>, GitFailed>
): HookDefinition<GitFailed> {
  return {
    name: 'fake-hook',
    summary: 'Answers every event the same way.',
    wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
    run: () => answer,
  }
}

const notARepo = new GitFailed({args: ['status'], stderr: 'no repo'})

const bashEvent =
  '{"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "ls"}}'

interface Printed {
  readonly stdout: readonly unknown[]
  readonly stderr: readonly unknown[]
}

const environment = Layer.mergeAll(
  Hook.layer,
  ConfigProvider.layer(ConfigProvider.fromUnknown({}))
)

async function printed<E>(
  hook: HookDefinition<E>,
  stdin: string
): Promise<Printed> {
  return EffectTest.run({
    layer: environment,
    effect: Effect.gen(function* () {
      const hooks = yield* Hook
      yield* hooks.run({hook, stdin})
      return {
        stdout: yield* TestConsole.logLines,
        stderr: yield* TestConsole.errorLines,
      }
    }),
  })
}

describe('Hook.run', () => {
  test('prints a denial as the one PreToolUse line Claude Code reads', async () => {
    const hook = hookAnswering(
      Effect.succeedSome(Decision.cases.Deny.make({reason: 'No.'}))
    )
    expect(await printed(hook, bashEvent)).toEqual({
      stdout: [
        '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"No."}}',
      ],
      stderr: [],
    })
  })

  test('prints context as the one PostToolUse line Claude Code reads', async () => {
    const hook = hookAnswering(
      Effect.succeedSome(
        Decision.cases.Context.make({context: 'a.ts: rule: x'})
      )
    )
    expect(await printed(hook, bashEvent)).toEqual({
      stdout: [
        '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"a.ts: rule: x"}}',
      ],
      stderr: [],
    })
  })

  test('allows with no output when the Hook has nothing to say', async () => {
    expect(await printed(hookAnswering(Effect.succeedNone), bashEvent)).toEqual(
      {stdout: [], stderr: []}
    )
  })

  test('hands the Hook the event, with keys it does not read left out', async () => {
    const seen = await EffectTest.run({
      layer: environment,
      effect: Effect.gen(function* () {
        const events = yield* Ref.make<readonly HookEvent[]>([])
        const hooks = yield* Hook
        yield* hooks.run({
          hook: {
            ...hookAnswering(Effect.succeedNone),
            run: event =>
              Ref.update(events, all => [...all, event]).pipe(
                Effect.as(Option.none())
              ),
          },
          stdin:
            '{"hook_event_name": "PreToolUse", "session_id": "s1", "cwd": "/x", "tool_name": "Bash", "tool_input": {"command": "ls", "timeout": 5}}',
        })
        return yield* Ref.get(events)
      }),
    })
    expect(seen).toEqual([
      {
        hook_event_name: 'PreToolUse',
        session_id: 's1',
        tool_name: 'Bash',
        tool_input: {command: 'ls'},
      },
    ])
  })

  test.each([
    ['empty stdin', ''],
    ['text that is not JSON', 'not json'],
    ['JSON that is not an object', '[1]'],
    ['an event with a field of the wrong type', '{"tool_name": 3}'],
  ])('allows %s, with one line on stderr', async (_kind, stdin) => {
    const hook = hookAnswering(
      Effect.succeedSome(Decision.cases.Deny.make({reason: 'No.'}))
    )
    expect(await printed(hook, stdin)).toEqual({
      stdout: [],
      stderr: ['fake-hook: stdin is not a hook event, allowing'],
    })
  })

  test('allows when the Hook cannot run, with one line on stderr', async () => {
    const hook = notARepo.pipe(Effect.fail, hookAnswering)
    const {stdout, stderr} = await printed(hook, bashEvent)
    expect(stdout).toEqual([])
    expect(stderr).toHaveLength(1)
    expect(String(stderr[0])).toStartWith(
      'fake-hook: could not run, allowing: '
    )
  })

  test('allows when the Hook dies of a defect, with the same line on stderr', async () => {
    const hook = hookAnswering(Effect.die(new Error('unreadable package.json')))
    const {stdout, stderr} = await printed(hook, bashEvent)
    expect(stdout).toEqual([])
    expect(stderr).toEqual([
      'fake-hook: could not run, allowing: Error: unreadable package.json',
    ])
  })
})

const editEvent =
  '{"hook_event_name": "PostToolUse", "tool_name": "Write", "tool_input": {"file_path": "/project/src/a.ts"}}'

/** A Hook that answers an edit with the findings a check gives for it. */
function hookChecking(
  check: AfterEditInput<never, never>['check']
): HookDefinition<never, Hook> {
  return {
    name: 'fake-hook',
    summary: 'Checks the files an edit touched.',
    wiring: [{event: 'PostToolUse', matcher: 'Write'}],
    run: event => Hook.use(hooks => hooks.afterEdit({event, check})),
  }
}

async function answered(hook: HookDefinition<never, Hook>, stdin: string) {
  return EffectTest.run({
    layer: rootLayer({CLAUDE_PROJECT_DIR: '/claude'}),
    effect: Effect.gen(function* () {
      const hooks = yield* Hook
      yield* hooks.run({hook, stdin})
      return yield* TestConsole.logLines
    }),
  })
}

describe('Hook.afterEdit', () => {
  test('answers an edit with one line of context for each finding of the edited file', async () => {
    const seen: unknown[] = []
    const hook = hookChecking(input => {
      seen.push(input)
      return Effect.succeed([
        {file: 'src/a.ts', line: 3, rule: 'a-rule', message: 'Fix it.'},
      ])
    })
    const stdout = await answered(hook, editEvent)
    expect(seen).toEqual([{root: '/claude', paths: ['/project/src/a.ts']}])
    expect(stdout).toHaveLength(1)
    expect(String(stdout[0])).toContain('src/a.ts:3: a-rule: Fix it.')
  })

  test('says nothing with no finding, for an event that is no edit, and for a tool that edits no file', async () => {
    const calls: unknown[] = []
    const clean = hookChecking(input => {
      calls.push(input)
      return Effect.succeed([])
    })
    expect(await answered(clean, editEvent)).toEqual([])
    expect(calls).toHaveLength(1)
    expect(await answered(clean, bashEvent)).toEqual([])
    expect(await answered(clean, editEvent.replace('Write', 'Read'))).toEqual(
      []
    )
    expect(calls).toHaveLength(1)
  })
})

function rootLayer(env: Record<string, string>) {
  return Layer.mergeAll(
    Hook.layer,
    ConfigProvider.layer(ConfigProvider.fromUnknown(env))
  )
}

describe('Hook.projectRoot', () => {
  test('is the folder Claude Code names', async () =>
    EffectTest.runLive({
      layer: rootLayer({CLAUDE_PROJECT_DIR: '/projects/consumer'}),
      effect: Effect.gen(function* () {
        const hooks = yield* Hook
        const root = yield* hooks.projectRoot.pipe(
          Effect.provideService(Hook.Directory, '/elsewhere')
        )
        expect(root).toBe('/projects/consumer')
      }),
    }))

  test('is the top of the git checkout of a hand run', async () =>
    EffectTest.runLive({
      layer: rootLayer({}),
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        yield* Subprocess.run({
          cmd: ['bash', '-ec', 'git init -q && mkdir -p src/deep'],
          cwd: folder,
        })
        const real = yield* Subprocess.run({cmd: ['pwd', '-P'], cwd: folder})
        const hooks = yield* Hook
        const root = yield* hooks.projectRoot.pipe(
          Effect.provideService(Hook.Directory, `${folder}/src/deep`)
        )
        expect(root).toBe(real.stdout.trim())
      }),
    }))

  test('is the folder of a hand run outside git', async () =>
    EffectTest.runLive({
      layer: rootLayer({}),
      effect: Effect.gen(function* () {
        const hooks = yield* Hook
        const root = yield* hooks.projectRoot.pipe(
          Effect.provideService(Hook.Directory, '/')
        )
        expect(root).toBe('/')
      }),
    }))
})
