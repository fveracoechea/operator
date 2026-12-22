import type {Mode} from './judge.ts'
import type {Answer, Release} from './opinion-fixtures-test.ts'

import {describe, expect, test} from 'bun:test'
import {Deferred, Effect, Exit, Fiber} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {OpinionFixturesTest} from './opinion-fixtures-test.ts'

const {layer, directory, runFixtures, fresh, makeHold, TWO_ATTEMPTS} =
  OpinionFixturesTest

describe('OpinionFixtures, a failed host', () => {
  test.each<[string, readonly string[], Mode, Answer[], Release]>([
    [
      'another fixture of its Reviewer',
      ['architecture:flag', 'architecture:pass'],
      {_tag: 'Samples', count: 1},
      ['fail', 'quiet'],
      'after-worktree',
    ],
    [
      'another sample',
      ['architecture:flag'],
      {_tag: 'Samples', count: 3},
      ['fail', 'cite', 'cite'],
      'at-failure',
    ],
  ])(
    'lets %s finish, and a rerun runs only the session that failed',
    async (_, fixtures, mode, answers, release) =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const cwd = yield* directory
          const failed = yield* runFixtures({
            cwd,
            host: fresh(
              {'architecture-reviewer': answers},
              makeHold({release})
            ),
            fixtures,
            mode,
          }).pipe(Effect.flip)
          expect(failed._tag).toBe('AgentHost.HostFailed')
          const rerun = fresh({})
          yield* runFixtures({cwd, host: rerun, fixtures, mode})
          expect(rerun.sessions.map(({agent}) => agent)).toEqual([
            'architecture-reviewer',
          ])
        }),
      })
  )

  test('an interrupt from outside stops every session', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const hold = makeHold({hangs: 2})
        const running = yield* Effect.forkChild(
          runFixtures({
            cwd,
            host: fresh(
              {
                'architecture-reviewer': ['hang'],
                'performance-reviewer': ['hang'],
              },
              hold
            ),
            fixtures: ['architecture:flag', 'performance:flag'],
            mode: TWO_ATTEMPTS,
          })
        )
        yield* Deferred.await(hold.started)
        const exit = yield* Fiber.interrupt(running).pipe(
          Effect.andThen(Fiber.await(running))
        )
        expect(Exit.hasInterrupts(exit)).toBe(true)
        expect(hold.interrupted.toSorted()).toEqual([
          'architecture-reviewer',
          'performance-reviewer',
        ])
      }),
    }))

  test('a defect in one session lets another sample finish, and a rerun runs only the session that died', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* directory
        const fixtures = ['architecture:flag']
        const mode: Mode = {_tag: 'Samples', count: 3}
        const died = yield* runFixtures({
          cwd,
          host: fresh(
            {'architecture-reviewer': ['die', 'cite', 'cite']},
            makeHold({release: 'at-failure'})
          ),
          fixtures,
          mode,
        }).pipe(Effect.exit)
        expect(Exit.hasDies(died)).toBe(true)
        const rerun = fresh({})
        yield* runFixtures({cwd, host: rerun, fixtures, mode})
        expect(rerun.sessions.map(({agent}) => agent)).toEqual([
          'architecture-reviewer',
        ])
      }),
    }))
})
