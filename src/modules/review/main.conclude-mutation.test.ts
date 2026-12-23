import type {Mutation} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
    Layer.mock(MutationTesting, {}),
  ])
)

const SURVIVOR =
  'src/a.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'
const UNTESTED =
  'src/b.ts: untested: No test sits beside this unit, so no mutant can be killed. Write `b.test.ts` beside it.'
const NOT_TESTED =
  "src/c.ts: not tested: The tests beside this unit ran no test (1 skipped), so no mutant ran. Run `bun run test 'src/c.test.ts'` to see why."
const HELP =
  'Write a test beside the unit that fails on each survivor. When no test can tell a mutant apart, add `// Stryker disable next-line <Mutator>: <reason>` above its line.'

function mutation(change: Partial<Mutation>): Mutation {
  return {
    shards: 4,
    survivors: [],
    untested: [],
    notTested: [],
    incomplete: [],
    ...change,
  }
}

const concludeWith = Effect.fn('ReviewConcludeMutationTest.concludeWith')(
  function* (found: Mutation | undefined) {
    const review = yield* Review
    return yield* review.conclude({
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
      ...(found === undefined ? {} : {mutation: found}),
    })
  }
)

describe('Review.conclude, the Mutation Testing Row', () => {
  test('lists the survivors and the units with no test beside them in a fold under the row', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(
          mutation({survivors: [SURVIVOR], untested: [UNTESTED]})
        )
        expect(draft.body).toContain(
          [
            '🧬 Mutation testing: 1 survivor, 1 unit with no test beside it.',
            '',
            '<details><summary>🧬 1 survivor, 1 unit with no test beside it</summary>',
            '',
            '```text',
            SURVIVOR,
            UNTESTED,
            '```',
            '',
            HELP,
            '',
            '</details>',
          ].join('\n')
        )
      }),
    }))

  test('counts the units whose tests did not run', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const one = yield* concludeWith(mutation({notTested: [NOT_TESTED]}))
        expect(one.body).toContain(
          [
            '🧬 Mutation testing: 0 survivors, 1 unit whose tests did not run.',
            '',
            '<details><summary>🧬 0 survivors, 1 unit whose tests did not run</summary>',
            '',
            '```text',
            NOT_TESTED,
            '```',
            '',
            '</details>',
          ].join('\n')
        )
        const two = yield* concludeWith(
          mutation({notTested: [NOT_TESTED, NOT_TESTED]})
        )
        expect(two.body).toContain(
          '🧬 Mutation testing: 0 survivors, 2 units whose tests did not run.'
        )
      }),
    }))

  test('the fold lists at most 50 lines, and counts the rest', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(
          mutation({survivors: Array.from({length: 53}, () => SURVIVOR)})
        )
        const lines = draft.body.split('\n')
        expect(lines.filter(line => line === SURVIVOR)).toHaveLength(50)
        expect(draft.body).toContain('And 3 more.')
      }),
    }))

  test('names each shard that did not complete, and a single run without a shard', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const sharded = yield* concludeWith(
          mutation({incomplete: [{shard: 2, reason: 'the install failed'}]})
        )
        expect(sharded.body).toContain(
          [
            '🧬 Mutation testing: 0 survivors.',
            '⚠️ Mutation testing shard 2 of 4 did not complete: the install failed.',
          ].join('\n')
        )
        const single = yield* concludeWith(
          mutation({shards: 1, incomplete: [{reason: 'it hit @org'}]})
        )
        expect(single.body).toContain(
          '⚠️ Mutation testing did not complete: it hit &#64;org.'
        )
      }),
    }))

  test('a survivor requests changes, as a blocker does', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(mutation({survivors: [SURVIVOR]}))
        expect(draft.event).toBe('REQUEST_CHANGES')
        expect(draft.body).toContain('1 mutation survivor to kill')
        expect(draft.survivors).toBe(1)
      }),
    }))

  test('a unit with no test beside it does not hold the approval', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(mutation({untested: [UNTESTED]}))
        expect(draft.event).toBe('APPROVE')
      }),
    }))

  test('a shard that did not complete only comments, since it may hide a survivor', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(
          mutation({incomplete: [{shard: 1, reason: 'stopped'}]})
        )
        expect(draft.event).toBe('COMMENT')
      }),
    }))

  test('a run without mutation testing has no row', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* concludeWith(undefined)
        expect(draft.body).not.toContain('Mutation testing')
        expect(draft.event).toBe('APPROVE')
      }),
    }))
})
