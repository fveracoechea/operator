import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Exit, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Hook} from './main.ts'

function withEnv(env: Record<string, string>) {
  return Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromUnknown(env)
  )
}

const modes = Effect.fnUntraced(function* (folder: string) {
  return yield* Effect.forEach(
    ['operator/adr-gate', 'operator/adr-gate/s1'],
    path =>
      Effect.promise(async () => Bun.file(`${folder}/${path}`).stat()).pipe(
        Effect.map(({mode}) => mode.toString(8).slice(-3))
      ),
    {concurrency: 'unbounded'}
  )
})

describe('the adr-gate grant file', () => {
  test.each([
    ['the retired Skill marker', ''],
    ['an unversioned Grant', 'domain-modeling\n'],
  ])('%s does not grant access', async (_name, text) =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const state = yield* Files.tempFolder
        yield* Files.writePrivate({
          path: `${state}/operator/adr-gate/s1`,
          text,
        })
        const granted = yield* Effect.gen(function* () {
          const hooks = yield* Hook
          return yield* hooks.granted('s1')
        }).pipe(withEnv({XDG_STATE_HOME: state}))
        expect(granted).toBe(false)
      }),
    })
  )

  test.skipIf(process.getuid?.() === 0)(
    'an unreadable Grant is treated as absent',
    async () =>
      EffectTest.run({
        layer: Hook.layer,
        effect: Effect.gen(function* () {
          const state = yield* Files.tempFolder
          const path = `${state}/operator/adr-gate/s1`
          yield* Effect.gen(function* () {
            const hooks = yield* Hook
            yield* hooks.grant('s1')
            const chmod = yield* Subprocess.run({cmd: ['chmod', '000', path]})
            expect(chmod.exitCode).toBe(0)
            const granted = yield* hooks.granted('s1')
            expect(granted).toBe(false)
            yield* hooks.revoke('s1')
          }).pipe(withEnv({XDG_STATE_HOME: state}))
          const exists = yield* Files.exists(path)
          expect(exists).toBe(false)
        }),
      })
  )

  test('grants one session, until that session is revoked', async () =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const state = yield* Files.tempFolder
        const granted = yield* Effect.gen(function* () {
          const hooks = yield* Hook
          yield* hooks.grant('s1')
          const before = [
            yield* hooks.granted('s1'),
            yield* hooks.granted('s2'),
          ]
          yield* hooks.revoke('s1')
          yield* hooks.revoke('never-granted')
          return [...before, yield* hooks.granted('s1')]
        }).pipe(withEnv({XDG_STATE_HOME: state}))
        expect(granted).toEqual([true, false, false])
      }),
    }))

  test('is a file only its owner reads, under XDG_STATE_HOME', async () =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const state = yield* Files.tempFolder
        yield* Effect.gen(function* () {
          const hooks = yield* Hook
          yield* hooks.grant('s1')
        }).pipe(withEnv({XDG_STATE_HOME: state}))
        const found = yield* modes(state)
        expect(found).toEqual(['700', '600'])
      }),
    }))

  test.each([
    ['no XDG_STATE_HOME', {}],
    ['an empty XDG_STATE_HOME', {XDG_STATE_HOME: ''}],
  ])('lives under ~/.local/state with %s', async (_case, env) =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const home = yield* Files.tempFolder
        yield* Effect.gen(function* () {
          const hooks = yield* Hook
          yield* hooks.grant('s1')
        }).pipe(withEnv({...env, HOME: home}))
        const kept = yield* Files.exists(
          `${home}/.local/state/operator/adr-gate/s1`
        )
        expect(kept).toBe(true)
      }),
    })
  )

  test('a session id that is not a filename never leaves the state folder', async () =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const state = yield* Files.tempFolder
        const outside = `${state}/escaped`
        yield* Files.writeText({path: outside, text: 'kept'})
        const granted = yield* Effect.gen(function* () {
          const hooks = yield* Hook
          yield* hooks.grant('../../escaped')
          yield* hooks.revoke('../../escaped')
          return yield* hooks.granted('../../escaped')
        }).pipe(withEnv({XDG_STATE_HOME: state}))
        const text = yield* Files.readText(outside)
        const listed = yield* Subprocess.run({cmd: ['ls', '-A'], cwd: state})
        expect({granted, text, entries: listed.stdout}).toEqual({
          granted: false,
          text: Option.some('kept'),
          entries: 'escaped\n',
        })
      }),
    }))

  test('reads a grant under the home folder of the user when HOME is not set', async () =>
    EffectTest.run({
      layer: Hook.layer,
      effect: Effect.gen(function* () {
        const hooks = yield* Hook
        const granted = yield* hooks
          .granted('a-session-no-test-grants')
          .pipe(withEnv({}), Effect.exit)
        expect(granted).toEqual(Exit.succeed(false))
      }),
    }))
})
