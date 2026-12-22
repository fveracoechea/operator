import {expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {MutationIncomplete, Review} from './main.ts'

const mocks = Layer.mergeAll(
  Layer.mock(AgentHost, {}),
  Layer.mock(CommentSicko, {}),
  Layer.mock(ReviewTarget, {}),
  Layer.mock(Git, {}),
  Layer.mock(GitHub, {})
)

const RUN = {
  cwd: '/project',
  since: 'a'.repeat(40),
  base: 'a'.repeat(40),
  shard: {index: 1, count: 1},
  timings: {},
  timeLimit: 10,
}

test('a shard that stopped early is a result, marked incomplete with the survivors it had found', async () =>
  EffectTest.run({
    layer: Review.layerNoDeps.pipe(
      Layer.provide([
        mocks,
        MutationTesting.layerTest({
          'src/a.ts': {
            survivors: [
              {
                line: 2,
                mutator: 'BooleanLiteral',
                original: 'true',
                replacement: 'false',
              },
            ],
          },
          'src/b.ts': {fails: 'src/b.ts ran out of time'},
        }),
      ])
    ),
    effect: Effect.gen(function* () {
      const review = yield* Review
      const shard = yield* review.mutateShard(RUN)
      expect(shard).toEqual({
        _tag: 'Incomplete',
        reason: 'src/b.ts ran out of time',
        found: {
          survivors: [
            'src/a.ts:2: survived: BooleanLiteral: `true` to `false`',
          ],
          untested: [],
          notTested: [],
        },
      })
    }),
  }))

test('a shard that could not run fails, so no Step Record keeps it from running again', async () =>
  EffectTest.run({
    layer: Review.layerNoDeps.pipe(
      Layer.provide([
        mocks,
        Layer.mock(MutationTesting, {
          run: () => Effect.die(new Error('git diff exited 128')),
        }),
      ])
    ),
    effect: Effect.gen(function* () {
      const review = yield* Review
      const failed = yield* Effect.flip(review.mutateShard(RUN))
      expect(failed).toBeInstanceOf(MutationIncomplete)
      expect(failed.found).toBeUndefined()
    }),
  }))
