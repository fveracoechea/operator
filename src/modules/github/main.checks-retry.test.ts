import type {Answer} from '../../fixtures/github.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Fiber} from 'effect'
import {TestClock} from 'effect/testing'

import {cannedGh, HEAD} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const BAD_GATEWAY: Answer = {
  exitCode: 1,
  stderr: 'gh: Bad Gateway (HTTP 502)',
}

const RATE_LIMITED: Answer = {
  exitCode: 1,
  stderr: 'gh: API rate limit exceeded (HTTP 403)',
}

const PASSED: Answer = {
  body: {
    total_count: 1,
    check_runs: [
      {
        id: 1,
        name: 'Lint',
        status: 'completed',
        conclusion: 'success',
        check_suite: {id: 1},
      },
    ],
  },
}

/** Waits for the Lint check on a `gh` that gives `answers` in order. */
const waitOn = Effect.fn('ChecksRetryTest.waitOn')(function* (
  answers: readonly Answer[]
) {
  const fake = cannedGh(answers)
  const github = yield* GitHub
  const fiber = yield* github
    .waitForChecks({cwd: '/repo', sha: HEAD, names: ['Lint']})
    .pipe(
      Effect.provideService(GitHub.Gh, fake.gh),
      Effect.result,
      Effect.forkChild
    )
  yield* TestClock.adjust('1 hour')
  const result = yield* Fiber.join(fiber)
  return {result, calls: fake.calls}
})

describe('GitHub.waitForChecks on a failing GitHub', () => {
  test('polls again after a 502 and after a rate limit, and decides on the next answer', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {result, calls} = yield* waitOn([
          BAD_GATEWAY,
          RATE_LIMITED,
          BAD_GATEWAY,
          PASSED,
        ])
        expect(result).toMatchObject({
          _tag: 'Success',
          success: {_tag: 'Passed', checks: ['Lint']},
        })
        expect(calls).toHaveLength(4)
      }),
    }))

  test('fails with the last error after four failed polls in a row', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {result, calls} = yield* waitOn([
          BAD_GATEWAY,
          BAD_GATEWAY,
          BAD_GATEWAY,
          BAD_GATEWAY,
          PASSED,
        ])
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {reason: 'failed', detail: 'gh: Bad Gateway (HTTP 502)'},
        })
        expect(calls).toHaveLength(4)
      }),
    }))

  test('fails at once on an error no later poll can outlive', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {result, calls} = yield* waitOn([
          {exitCode: 1, stderr: 'gh: Not Found (HTTP 404)'},
          PASSED,
        ])
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {reason: 'not-found'},
        })
        expect(calls).toHaveLength(1)
      }),
    }))
})
