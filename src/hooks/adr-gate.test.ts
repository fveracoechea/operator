import type {HookEvent} from '../modules/hook/main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Adr} from '../modules/adr/main.ts'
import {Hook, HookEvent as HookEventSchema} from '../modules/hook/main.ts'
import {AdrGate} from './adr-gate.ts'

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(HookEventSchema))

type Answer = 'allow' | 'deny' | 'could not check'

/** Each event's answer, in one project and one state folder, in order. */
async function answers(events: readonly HookEvent[]) {
  return EffectTest.run({
    layer: Layer.mergeAll(Hook.layer, Adr.layer),
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      const state = yield* Files.tempFolder
      yield* Files.writeText({path: `${root}/docs/adr/0001-old.md`, text: ''})
      const hooks = yield* Hook
      const seen: Answer[] = []
      for (const event of events) {
        const stdin = yield* encodeEvent(event)
        const before = (yield* TestConsole.logLines).length
        const errorsBefore = (yield* TestConsole.errorLines).length
        yield* hooks.run({hook: AdrGate, stdin}).pipe(
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({
              CLAUDE_PROJECT_DIR: root,
              XDG_STATE_HOME: state,
            })
          )
        )
        const lines = yield* TestConsole.logLines
        const errors = yield* TestConsole.errorLines
        if (errors.length > errorsBefore) seen.push('could not check')
        else seen.push(lines.length > before ? 'deny' : 'allow')
      }
      return seen
    }),
  })
}

function edit(path: string, session = 's1'): HookEvent {
  return {
    hook_event_name: 'PreToolUse',
    session_id: session,
    tool_name: 'Edit',
    tool_input: {file_path: path},
  }
}

function skill(name: string, session = 's1'): HookEvent {
  return {
    hook_event_name: 'PostToolUse',
    session_id: session,
    tool_name: 'Skill',
    tool_input: {skill: name},
  }
}

describe('adr-gate', () => {
  test('denies an edit under docs/adr before domain-modeling succeeds', async () => {
    expect(await answers([edit('docs/adr/0002-new.md')])).toEqual(['deny'])
  })

  test('allows an edit elsewhere', async () => {
    expect(await answers([edit('src/a.ts')])).toEqual(['allow'])
  })

  test('denies a notebook under docs/adr', async () => {
    expect(
      await answers([
        {
          hook_event_name: 'PreToolUse',
          session_id: 's1',
          tool_name: 'NotebookEdit',
          tool_input: {notebook_path: 'docs/adr/a.ipynb'},
        },
      ])
    ).toEqual(['deny'])
  })

  test('only a successful domain-modeling invocation grants its session until SessionEnd', async () => {
    const load = skill('domain-modeling')
    const write = edit('docs/adr/0002-new.md')
    expect(
      await answers([
        write,
        {...load, hook_event_name: 'PreToolUse'},
        write,
        {...load, hook_event_name: 'PostToolUseFailure'},
        write,
        skill('adr'),
        write,
        load,
        write,
        edit('docs/adr/0002-new.md', 's2'),
        {hook_event_name: 'SessionEnd', session_id: 's1'},
        write,
      ])
    ).toEqual([
      'deny',
      'allow',
      'deny',
      'allow',
      'deny',
      'allow',
      'deny',
      'allow',
      'allow',
      'deny',
      'allow',
      'deny',
    ])
  })

  test('the skill name may come as name, and another skill grants nothing', async () => {
    expect(
      await answers([
        skill('tdd'),
        edit('docs/adr/0002-new.md'),
        {
          hook_event_name: 'PostToolUse',
          session_id: 's1',
          tool_name: 'Skill',
          tool_input: {name: 'domain-modeling'},
        },
        edit('docs/adr/0002-new.md'),
      ])
    ).toEqual(['allow', 'deny', 'allow', 'allow'])
  })

  test('a Skill call with no input grants nothing', async () => {
    expect(
      await answers([
        {hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Skill'},
        edit('docs/adr/0002-new.md'),
      ])
    ).toEqual(['allow', 'deny'])
  })

  test('answers nothing after an edit', async () => {
    expect(
      await answers([
        {...edit('docs/adr/0002-new.md'), hook_event_name: 'PostToolUse'},
      ])
    ).toEqual(['allow'])
  })

  test('denies an edit under docs/adr when neither HOME nor XDG_STATE_HOME is set', async () =>
    EffectTest.run({
      layer: Layer.mergeAll(Hook.layer, Adr.layer),
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const hooks = yield* Hook
        const stdin = yield* encodeEvent(
          edit('docs/adr/0002-new.md', 'a-session-no-test-grants')
        )
        yield* hooks
          .run({hook: AdrGate, stdin})
          .pipe(
            Effect.provideService(
              ConfigProvider.ConfigProvider,
              ConfigProvider.fromUnknown({CLAUDE_PROJECT_DIR: root})
            )
          )
        const errors = yield* TestConsole.errorLines
        const lines = yield* TestConsole.logLines
        expect(errors).toEqual([])
        expect(lines).toHaveLength(1)
      }),
    }))
})
