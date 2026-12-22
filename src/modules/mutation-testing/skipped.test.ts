import {describe, expect, test} from 'bun:test'
import {Clock, Duration, Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Skipped} from './skipped.ts'

/** A project whose `a.test.ts` holds these lines, run by `bun test`. */
const suite = Effect.fn('SkippedTest.suite')(function* (
  lines: readonly string[]
) {
  const root = yield* Files.tempFolder
  yield* Files.writeText({
    path: `${root}/package.json`,
    text: '{"scripts": {"test": "bun test"}}',
  })
  yield* Files.writeText({
    path: `${root}/a.test.ts`,
    text: ["import {describe, test} from 'bun:test'", ...lines].join('\n'),
  })
  return root
})

const RUN = "bun run test --bail 'a.test.ts'"

interface WhyInput {
  readonly root: string
  readonly command: string
  readonly timeout?: Duration.Duration
}

const whyOf = Effect.fn('SkippedTest.whyOf')(function* (input: WhyInput) {
  const found = yield* Skipped.ranNoTest(input)
  return Option.getOrUndefined(found)
})

describe('Skipped.ranNoTest', () => {
  test('a suite that skips every test ran no test, with the count', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* suite([
          "describe.skipIf(true)('a', () => { test('b', () => {}) })",
        ])
        const why = yield* whyOf({root, command: RUN})
        expect(why).toBe('ran no test (1 skipped)')
      }),
    }))

  test('skipped and todo tests are both counted', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* suite([
          "test.skip('a', () => {})",
          "test.skip('b', () => {})",
          "test.todo('c')",
        ])
        const why = yield* whyOf({root, command: RUN})
        expect(why).toBe('ran no test (2 skipped, 1 todo)')
      }),
    }))

  test('one test that runs is enough, also beside a skipped one', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* suite([
          "test('a', () => {})",
          "test.skip('b', () => {})",
        ])
        const why = yield* whyOf({root, command: RUN})
        expect(why).toBeUndefined()
      }),
    }))

  test('a suite that fails is left to Stryker, which says so', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* suite([
          "test('a', () => { throw new Error('x') })",
          "test.skip('b', () => {})",
        ])
        const why = yield* whyOf({root, command: RUN})
        expect(why).toBeUndefined()
      }),
    }))

  test('a summary of 0 pass and 0 fail with nothing skipped ran no test, and only whole summary lines count', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const output = [
          '0 pass',
          ' 12 skip',
          ' 0 fail',
          ' ok 3 pass',
          ' 3 passed later',
        ].join('\\n')
        const found = yield* Effect.forEach(
          [
            `printf '${output}\\n'`,
            "printf ' 0 pass\\n 0 fail\\n'",
            "printf ' 0 pass\\n 0 fail\\n'; exit 1",
          ],
          command => whyOf({root, command}),
          {concurrency: 'unbounded'}
        )
        expect(found).toEqual([
          'ran no test (12 skipped)',
          'ran no test',
          undefined,
        ])
      }),
    }))

  test('output with no Bun summary cannot tell, so the unit is mutated', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const found = yield* Effect.forEach(
          ['echo ok', "printf ' 0 pass\\n'"],
          command => whyOf({root, command}),
          {concurrency: 'unbounded'}
        )
        expect(found).toEqual([undefined, undefined])
      }),
    }))

  test('a run past its time limit is stopped, and cannot tell', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const started = yield* Clock.currentTimeMillis
        const why = yield* whyOf({
          root,
          command: 'sleep 5',
          timeout: Duration.millis(100),
        })
        expect(why).toBeUndefined()
        const ended = yield* Clock.currentTimeMillis
        expect(ended - started).toBeLessThan(2000)
      }),
    }))

  test('a run within its time limit still tells', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* suite([
          "describe.skipIf(true)('a', () => { test('b', () => {}) })",
        ])
        const why = yield* whyOf({
          root,
          command: RUN,
          timeout: Duration.seconds(30),
        })
        expect(why).toBe('ran no test (1 skipped)')
      }),
    }))
})
