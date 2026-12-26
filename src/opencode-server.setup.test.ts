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

const ADR_DENIAL = 'written through the `domain-modeling` skill'

class HookRefused extends Schema.TaggedError<HookRefused>()(
  'HookRefused',
  {}
) {}

const SessionID = Schema.String.pipe(Schema.brand('SessionID'))
const NO_SESSION = SessionID.make('')

type EvaluatePermission = Parameters<PluginContext['permission']['hook']>[1]

const ADR_PATH = 'docs/adr/0099-new.md'

test('the Plugin grants on completion and revokes when OpenCode deletes that session', async () =>
  EffectTest.runLive({
    effect: Effect.gen(function* () {
      const evaluations: EvaluatePermission[] = []
      const atCompletion: string[] = []
      const afterDeletion = Promise.withResolvers<string>()
      async function check(sessionID: string) {
        const permission: Parameters<EvaluatePermission>[0] = {
          sessionID: SessionID.make(sessionID),
          action: 'edit',
          resources: [ADR_PATH],
          effect: 'allow',
        }
        await Promise.all(
          evaluations.map(async evaluate => evaluate(permission))
        )
        return permission.effect
      }
      const {calls, opencode} = yield* served({
        skills: ['domain-modeling'],
        context: context => ({
          ...context,
          permission: {
            ...context.permission,
            hook: async (name, callback) => {
              evaluations.push(callback)
              return context.permission.hook(name, callback)
            },
          },
          tool: {
            ...context.tool,
            hook: async (name, callback) => {
              if (name !== 'execute.after')
                return context.tool.hook(name, callback)
              return context.tool.hook(name, async event => {
                if (event.tool === 'skill')
                  atCompletion.push(await check(event.sessionID))
                await callback(event)
                if (event.tool === 'skill')
                  atCompletion.push(await check(event.sessionID))
              })
            },
          },
          event: {
            ...context.event,
            async *subscribe(options) {
              for await (const event of context.event.subscribe(options)) {
                yield event
                if (event.type === 'session.deleted')
                  afterDeletion.resolve(await check(event.data.sessionID))
              }
            },
          },
        }),
      })
      const {sessionID, outcomes} = yield* calls([
        write(ADR_PATH),
        skill('domain-modeling'),
        write(ADR_PATH),
      ])
      expect(verdicts(outcomes)).toEqual(['failed', 'ran', 'ran'])
      expect(atCompletion).toEqual(['deny', 'allow'])
      yield* opencode.sessions.remove({sessionID})
      const revoked = yield* Effect.promise(
        async () => afterDeletion.promise
      ).pipe(Effect.timeout('5 seconds'))
      expect(revoked).toBe('deny')
    }),
  }))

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
            event.tool === 'skill'
              ? {...event, input: {name: 'domain-modeling'}}
              : event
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
          skills: ['domain-modeling'],
          context: withoutSessionIds,
        })
        const ran = yield* calls([
          skill('domain-modeling'),
          write('docs/adr/0099-new.md'),
        ])
        expect(verdicts(ran.outcomes)).toEqual(['ran', 'failed'])
        expect(reasons(ran.outcomes)).toContain(ADR_DENIAL)
      }),
    }))

  test('a skill call whose input names no skill grants nothing and logs a warning', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const {calls, operatorLogs} = yield* served({
          skills: ['domain-modeling'],
          context: withRenamedSkillInput,
        })
        const ran = yield* calls([
          skill('domain-modeling'),
          write('docs/adr/0099-new.md'),
        ])
        expect(verdicts(ran.outcomes)).toEqual(['ran', 'failed'])
        expect(operatorLogs().map(entry => entry.level)).toEqual(['Warn'])
        expect(operatorLogs()[0]?.message).toContain(
          'operator: adr-gate: a skill call\'s input names no skill: {"name":"domain-modeling"}'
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
