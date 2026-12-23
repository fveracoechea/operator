import type {Mutation, RoundOutcome} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(MutationTesting, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
  ])
)

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

const SURVIVOR =
  'src/a.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'
const NOT_TESTED =
  "src/c.ts: not tested: The tests beside this unit ran no test (1 skipped), so no mutant ran. Run `bun run test 'src/c.test.ts'` to see why."

function mutation(change: Partial<Mutation>): Mutation {
  return {
    shards: 2,
    survivors: [],
    untested: [],
    notTested: [],
    incomplete: [],
    ...change,
  }
}

/** Round 1 by a listed author, where the one Reviewer found nothing. */
const concludeWith = Effect.fn('ReviewConcludeRoundMutationTest.concludeWith')(
  function* (found: Mutation | undefined) {
    const review = yield* Review
    const outcome: RoundOutcome = yield* review.concludeRound({
      round: {round: 1, triggers: [], skipped: []},
      head: HEAD,
      verified: [
        {
          reviewer: 'review-correctness',
          findings: [],
          outOfScope: 0,
          unanchored: [],
          adrChecks: [],
        },
      ],
      incomplete: [],
      live: {
        state: {
          rounds: [],
          refusals: [],
          threads: [],
          labels: [],
          ownLabel: false,
        },
        head: HEAD,
        author: 'fveracoechea',
      },
      context: {run: 7, bot: 'operator[bot]', approval: true},
      ...(found === undefined ? {} : {mutation: found}),
    })
    if (outcome._tag !== 'Review')
      return yield* Effect.die(new Error(`${outcome._tag} is not a Review`))
    return outcome.review
  }
)

describe('Review.concludeRound, with mutation testing', () => {
  test('a survivor requests changes with no Reviewer blocker, and the row lists it', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* concludeWith(mutation({survivors: [SURVIVOR]}))
        expect(review.event).toBe('REQUEST_CHANGES')
        expect(review.body).toContain(
          '0 blockers to fix, and 1 mutation survivor to kill.'
        )
        expect(review.body).toContain('🧬 Mutation testing: 1 survivor.')
        expect(review.body).toContain(SURVIVOR)
        expect(review.marker.mutation).toBe('survivors')
      }),
    }))

  test('with no survivor in any shard, the Round approves, the row says so, and the marker says passed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* concludeWith(mutation({}))
        expect(review.event).toBe('APPROVE')
        expect(review.body).toContain('🧬 Mutation testing: 0 survivors.')
        expect(review.marker.mutation).toBe('passed')
      }),
    }))

  test('a unit whose tests ran no test does not request changes, and the row says so', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* concludeWith(mutation({notTested: [NOT_TESTED]}))
        expect(review.event).toBe('APPROVE')
        expect(review.body).toContain(
          '🧬 Mutation testing: 0 survivors, 1 unit whose tests did not run.'
        )
        expect(review.body).toContain(NOT_TESTED)
      }),
    }))

  test('a shard that did not complete holds the approval, says why, and the marker says failed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* concludeWith(
          mutation({incomplete: [{shard: 2, reason: 'ran out of time'}]})
        )
        expect(review.event).toBe('COMMENT')
        expect(review.body).toContain(
          'The bot does not approve this pull request, because mutation testing did not complete.'
        )
        expect(review.body).toContain(
          '⚠️ Mutation testing shard 2 of 2 did not complete: ran out of time.'
        )
        expect(review.marker.mutation).toBe('failed')
      }),
    }))

  test('a Round with no mutation testing has no row and no mutation in its marker', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* concludeWith(undefined)
        expect(review.event).toBe('APPROVE')
        expect(review.body).not.toContain('Mutation testing')
        expect(review.marker.mutation).toBeUndefined()
      }),
    }))
})
