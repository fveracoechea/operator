import type {PluginContext} from './fixtures/opencode-server.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'

import {
  reasons,
  served,
  skill,
  verdicts,
  write,
} from './fixtures/opencode-calls.ts'
import {EffectTest} from './lib/effect-test.ts'

const ADR_DENIAL = 'written through the `adr` skill'

class HookRefused extends Schema.TaggedError<HookRefused>()(
  'HookRefused',
  {}
) {}

const NO_SESSION = Schema.String.pipe(Schema.brand('SessionID')).make('')

/** The context whose Policy hooks read every call as one with no session id. */
function withoutSessionIds(context: PluginContext): PluginContext {
  return {
    ...context,
    permission: {
      ...context.permission,
      hook: async (name, callback) =>
        context.permission.hook(name, async event => {
          const blank = {...event, sessionID: NO_SESSION}
          await callback(blank)
          event.effect = blank.effect
          if (blank.message !== undefined) event.message = blank.message
        }),
    },
    tool: {
      ...context.tool,
      hook: async (name, callback) =>
        context.tool.hook(name, async event =>
          callback({...event, sessionID: NO_SESSION})
        ),
    },
  }
}

/** The context whose `skill` calls name their skill under another field. */
function withRenamedSkillInput(context: PluginContext): PluginContext {
  return {
    ...context,
    tool: {
      ...context.tool,
      hook: async (name, callback) =>
        context.tool.hook(name, async event =>
          callback(
            event.tool === 'skill' ? {...event, input: {name: 'adr'}} : event
          )
        ),
    },
  }
}

describe('the ADR grant, on a call the Plugin cannot place', () => {
  test('a call with an empty session id is never granted', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls} = yield* served({
          skills: ['adr'],
          context: withoutSessionIds,
        })
        const ran = yield* calls([skill('adr'), write('docs/adr/0099-new.md')])
        expect(verdicts(ran.outcomes)).toEqual(['ran', 'failed'])
        expect(reasons(ran.outcomes)).toContain(ADR_DENIAL)
      }),
    }))

  test('a skill call whose input names no skill grants nothing and logs a warning', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({
          skills: ['adr'],
          context: withRenamedSkillInput,
        })
        const ran = yield* calls([skill('adr'), write('docs/adr/0099-new.md')])
        expect(verdicts(ran.outcomes)).toEqual(['ran', 'failed'])
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Warn'])
        expect(operatorLogs()[0]?.message).toContain(
          'operator: adr-gate: a skill call\'s input names no skill: {"name":"adr"}'
        )
      }),
    }))
})

describe('a setup that rejects partway', () => {
  test('disposes the runtime and stops listening for deleted sessions', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const seen = {disposed: false, signals: new Array<AbortSignal>()}
        let hooks = 0
        yield* Effect.exit(
          served({
            layer: Layer.effectDiscard(
              Effect.addFinalizer(() =>
                Effect.sync(() => {
                  seen.disposed = true
                })
              )
            ),
            context: context => ({
              ...context,
              event: {
                subscribe: options => {
                  if (options?.signal !== undefined)
                    seen.signals.push(options.signal)
                  return context.event.subscribe(options)
                },
              },
              permission: {
                ...context.permission,
                hook: async (name, callback) => {
                  hooks += 1
                  if (hooks === 2) throw new HookRefused()
                  return context.permission.hook(name, callback)
                },
              },
            }),
          })
        )
        expect(seen.disposed).toBe(true)
        expect(seen.signals.map(signal => signal.aborted)).toEqual([true])
      }),
    }))
})
