import type {Seed} from '../fixtures/code-review-round.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  headOf,
  LISTED,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {CodeReview} from './code-review.ts'

test('a Round whose mutation run stops early still requests changes on the survivors it found', async () => {
  const writes: TestWrite[] = []
  const seed: Seed = {}
  await EffectTest.runLive({
    layer: roundLayer({
      calls: [],
      writes,
      seed,
      author: LISTED,
      mutation: {
        'a.ts': {
          survivors: [
            {
              line: 2,
              mutator: 'ArithmeticOperator',
              original: 'x - y',
              replacement: 'x + y',
            },
          ],
        },
        'b.ts': {fails: 'b.ts ran out of time'},
      },
    }),
    effect: Effect.gen(function* () {
      const cwd = yield* pulled
      seed.head = yield* headOf(cwd)
      yield* runSelected({
        definition: CodeReview,
        input: {
          target: {_tag: 'PullRequest', number: 7},
          round: roundOf(7001),
          ci: {'mutation-testing': true},
        },
        cwd,
      })
    }),
  })
  const [review] = reviewsIn(writes)
  expect(review?.event).toBe('REQUEST_CHANGES')
  expect(review?.body).toContain('1 mutation survivor to kill')
  expect(review?.body).toContain('did not complete: b.ts ran out of time')
  expect(review?.body).toContain('"mutation":"failed"')
})
