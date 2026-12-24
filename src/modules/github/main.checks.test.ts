import {describe, expect, test} from 'bun:test'
import {Clock, Effect, Fiber} from 'effect'
import {TestClock} from 'effect/testing'

import {cannedGh, fakeGh, HEAD} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const POLL = 10_000
const GRACE = 120_000
const TIMEOUT = 20 * 60_000

interface Run {
  readonly id: number
  readonly name: string
  readonly status: string
  readonly conclusion: string | null
  readonly check_suite: {readonly id: number} | null
}

let ids = 0

function run(name: string, overrides: Partial<Run> = {}): Run {
  const status = overrides.status ?? 'completed'
  ids += 1
  return {
    id: ids,
    name,
    status,
    conclusion: status === 'completed' ? 'success' : null,
    check_suite: {id: 1},
    ...overrides,
  }
}

interface WaitInput {
  readonly names: readonly string[]
  readonly runsAt: (elapsed: number) => readonly Run[]
}

/**
 * Waits for the checks on a `gh` that lists `runsAt` the time of each poll,
 * and returns the verdict with the time each poll ran.
 */
const waitOn = Effect.fn('ChecksTest.waitOn')(function* (input: WaitInput) {
  const {names, runsAt} = input
  const polls: number[] = []
  const fake = fakeGh(() =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      polls.push(now)
      const runs = runsAt(now)
      return {body: {total_count: runs.length, check_runs: runs}}
    })
  )
  const github = yield* GitHub
  const fiber = yield* github
    .waitForChecks({cwd: '/repo', sha: HEAD, names})
    .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.forkChild)
  yield* TestClock.adjust('1 hour')
  const verdict = yield* Fiber.join(fiber)
  return {verdict, polls, calls: fake.calls}
})

describe('GitHub.waitForChecks with named checks', () => {
  test('lists the head commit check runs of the current repo, and passes once every named check passed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls, calls} = yield* waitOn({
          names: ['Lint', 'Typecheck'],
          runsAt: () => [run('Typecheck'), run('Lint'), run('Test')],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Lint', 'Typecheck']})
        expect(polls).toEqual([0])
        expect(calls[0]?.args).toEqual([
          'api',
          `repos/{owner}/{repo}/commits/${HEAD}/check-runs?filter=latest&per_page=100&page=1`,
        ])
      }),
    }))

  test('counts the latest run of each name, so a re-run replaces a failure', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const failed = run('Lint', {conclusion: 'failure'})
        const rerun = run('Lint')
        const {verdict} = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [rerun, failed],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Lint']})
      }),
    }))

  test('judges a name two workflows share once per check suite, so a pass in one never hides a failure in the other', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const failed = run('Lint', {conclusion: 'failure'})
        const passed = run('Lint', {check_suite: {id: 2}})
        const {verdict} = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [passed, failed, run('Lint', {check_suite: null})],
        })
        expect(verdict).toEqual({
          _tag: 'Failed',
          check: 'Lint',
          conclusion: 'failure',
        })
      }),
    }))

  test('names a check two workflows share once when both pass, and once when both still run', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const passed = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [run('Lint'), run('Lint', {check_suite: {id: 2}})],
        })
        const running = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [
            run('Lint', {status: 'queued'}),
            run('Lint', {status: 'queued', check_suite: {id: 2}}),
          ],
        })
        expect(passed.verdict).toEqual({_tag: 'Passed', checks: ['Lint']})
        expect(running.verdict).toEqual({_tag: 'TimedOut', pending: ['Lint']})
      }),
    }))

  test('counts a skipped or neutral check as passed, and one with no conclusion as failed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const passed = yield* waitOn({
          names: ['Lint', 'Format'],
          runsAt: () => [
            run('Lint', {conclusion: 'skipped'}),
            run('Format', {conclusion: 'neutral'}),
          ],
        })
        const failed = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [run('Lint', {conclusion: null})],
        })
        expect(passed.verdict._tag).toBe('Passed')
        expect(failed.verdict).toEqual({
          _tag: 'Failed',
          check: 'Lint',
          conclusion: 'failed',
        })
      }),
    }))

  test('polls until a running check completes', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: elapsed =>
            elapsed < 2 * POLL
              ? [run('Lint', {status: 'in_progress'})]
              : [run('Lint')],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Lint']})
        expect(polls).toEqual([0, POLL, 2 * POLL])
      }),
    }))

  test('decides on the poll that sees a failure', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [run('Lint', {conclusion: 'failure'})],
        })
        expect(verdict).toEqual({
          _tag: 'Failed',
          check: 'Lint',
          conclusion: 'failure',
        })
        expect(polls).toEqual([0])
      }),
    }))

  test('fails once the grace period ends with a named check missing', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls} = yield* waitOn({
          names: ['Lint', 'Format'],
          runsAt: () => [run('Format')],
        })
        expect(verdict).toEqual({_tag: 'Missing', names: ['Lint']})
        expect(polls.at(-1)).toBe(GRACE)
      }),
    }))

  test('fails at the timeout with the checks still running', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [run('Lint', {status: 'queued'})],
        })
        expect(verdict).toEqual({_tag: 'TimedOut', pending: ['Lint']})
        expect(polls.at(-1)).toBe(TIMEOUT)
      }),
    }))

  test('waits for a run that replaces a cancelled check', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cancelled = run('Lint', {conclusion: 'cancelled'})
        const replacement = run('Lint', {check_suite: {id: 2}})
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: elapsed =>
            elapsed < GRACE - POLL ? [cancelled] : [cancelled, replacement],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Lint']})
        expect(polls.at(-1)).toBe(GRACE - POLL)
      }),
    }))

  test('fails a cancelled check that nothing replaces once the grace period from when it was seen ends', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cancelled = run('Lint', {conclusion: 'cancelled'})
        const running = run('Lint', {status: 'in_progress', id: cancelled.id})
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: elapsed => (elapsed < POLL ? [running] : [cancelled]),
        })
        expect(verdict).toEqual({
          _tag: 'Failed',
          check: 'Lint',
          conclusion: 'cancelled',
        })
        expect(polls.at(-1)).toBe(POLL + GRACE)
      }),
    }))

  test('fails a cancelled check that only an older run of its name in another check suite passed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const older = run('Lint', {check_suite: {id: 2}})
        const cancelled = run('Lint', {conclusion: 'cancelled'})
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: () => [older, cancelled],
        })
        expect(verdict).toEqual({
          _tag: 'Failed',
          check: 'Lint',
          conclusion: 'cancelled',
        })
        expect(polls.at(-1)).toBe(GRACE)
      }),
    }))

  test('decides a check cancelled just before the timeout at the timeout', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cancelled = run('Lint', {conclusion: 'cancelled'})
        const running = run('Lint', {status: 'in_progress', id: cancelled.id})
        const {verdict, polls} = yield* waitOn({
          names: ['Lint'],
          runsAt: elapsed =>
            elapsed < TIMEOUT - POLL ? [running] : [cancelled],
        })
        expect(verdict._tag).toBe('Failed')
        expect(polls.at(-1)).toBe(TIMEOUT)
      }),
    }))
})

describe('GitHub.waitForChecks with no names', () => {
  test('waits for checks named lint, format or typecheck, and waits out the grace period before it passes', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict, polls} = yield* waitOn({
          names: [],
          runsAt: () => [
            run('Lint, Format, Knip, Typecheck'),
            run('Check oxlint rule drift', {conclusion: 'failure'}),
            run('Test', {conclusion: 'failure'}),
          ],
        })
        expect(verdict).toEqual({
          _tag: 'Passed',
          checks: ['Lint, Format, Knip, Typecheck'],
        })
        expect(polls.at(-1)).toBe(GRACE)
      }),
    }))

  test('fails at once on a failed matching check', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict} = yield* waitOn({
          names: [],
          runsAt: () => [run('CI / lint', {conclusion: 'failure'})],
        })
        expect(verdict).toEqual({
          _tag: 'Failed',
          check: 'CI / lint',
          conclusion: 'failure',
        })
      }),
    }))

  test('leaves out the review jobs a caller job named like a check runs', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict} = yield* waitOn({
          names: [],
          runsAt: () => [
            run('lint-review / Plan the round', {status: 'in_progress'}),
            run('Typecheck'),
          ],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Typecheck']})
      }),
    }))

  test("leaves out the round's Reviewers job and its mutation shards", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict} = yield* waitOn({
          names: [],
          runsAt: () => [
            run('lint-review / Review the round', {status: 'in_progress'}),
            run('lint-review / Mutation testing (shard 3/4)', {
              status: 'in_progress',
            }),
            run('Typecheck'),
          ],
        })
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Typecheck']})
      }),
    }))

  test('fails with no names missing when no check matches within the grace period', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {verdict} = yield* waitOn({
          names: [],
          runsAt: () => [run('Test')],
        })
        expect(verdict).toEqual({_tag: 'Missing', names: []})
      }),
    }))
})

describe('GitHub.waitForChecks paging', () => {
  test('reads every page of a long list', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const first = Array.from({length: 100}, (_, index) =>
          run(`Job ${index}`)
        )
        const fake = cannedGh([
          {body: {total_count: 101, check_runs: first}},
          {body: {total_count: 101, check_runs: [run('Lint')]}},
        ])
        const github = yield* GitHub
        const verdict = yield* github
          .waitForChecks({cwd: '/repo', sha: HEAD, names: ['Lint']})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(verdict).toEqual({_tag: 'Passed', checks: ['Lint']})
        expect(fake.calls.map(({args}) => args[1]?.slice(-6))).toEqual([
          'page=1',
          'page=2',
        ])
      }),
    }))

  test('fails rather than judge part of a list longer than five pages', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const page = Array.from({length: 100}, (_, index) =>
          run(`Job ${index}`)
        )
        const fake = fakeGh(() =>
          Effect.succeed({body: {total_count: 600, check_runs: page}})
        )
        const github = yield* GitHub
        const error = yield* github
          .waitForChecks({cwd: '/repo', sha: HEAD, names: ['Lint']})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error.reason).toBe('too-many-items')
        expect(fake.calls).toHaveLength(5)
      }),
    }))
})
