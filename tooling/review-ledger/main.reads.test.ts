import type {Answer} from '../../src/fixtures/github.ts'
import type {Routes} from './fixture.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Fiber} from 'effect'
import {TestClock, TestConsole} from 'effect/testing'

import {fakeGh} from '../../src/fixtures/github.ts'
import {EffectTest} from '../../src/lib/effect-test.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {
  finding,
  ledgerGh,
  ledgerSettings,
  pull,
  requestOf,
  searchAnswer,
  searchNode,
  thread,
  variablesOf,
} from './fixture.ts'
import {THRESHOLDS} from './ledger.ts'
import {reviewLedger} from './main.ts'

const RATE_LIMITED: Answer = {
  exitCode: 1,
  stderr: 'gh: API rate limit exceeded for installation (HTTP 403)',
}

const FIXED = Array.from({length: THRESHOLDS.lint.count}, (_, index) =>
  pull(index + 1, [thread(index + 1)])
)

interface CountInput {
  readonly routes: Routes
  readonly settings?: Readonly<Record<string, string | undefined>>
  readonly publish?: boolean
  readonly wait?: `${number} minutes`
}

/** Runs the ledger to its end, however long it waits on the test clock. */
function count(input: CountInput) {
  const gh = ledgerGh(input.routes)
  return Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse('2026-11-02T06:35:00Z'))
    const running = yield* Effect.forkChild(
      reviewLedger({publish: input.publish ?? false}).pipe(
        ledgerSettings({
          gh,
          ...(input.settings ? {settings: input.settings} : {}),
        })
      )
    )
    yield* TestClock.adjust(input.wait ?? '0 minutes')
    const exit = yield* Fiber.await(running)
    return {exit, calls: gh.calls, stdout: yield* TestConsole.logLines}
  })
}

describe('a read that GitHub rate limits', () => {
  test('is read again after a wait, and the run counts', async () => {
    let reads = 0
    const {exit, calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({
        routes: {
          graphql: () => {
            reads += 1
            return reads === 1 ? RATE_LIMITED : {body: searchAnswer(FIXED)}
          },
        },
        wait: '1 minutes',
      }),
    })
    expect(calls).toHaveLength(2)
    expect(Exit.isSuccess(exit) && exit.value.records).toHaveLength(1)
  })

  test('fails the run once three more reads were rate limited too', async () => {
    const {exit, calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({
        routes: {graphql: () => RATE_LIMITED},
        wait: '10 minutes',
      }),
    })
    expect(calls).toHaveLength(4)
    expect(Exit.isFailure(exit)).toBe(true)
  })
})

describe('the repositories of one run', () => {
  test('are read one at a time', async () => {
    let reading = 0
    let most = 0
    const gh = fakeGh(() =>
      Effect.gen(function* () {
        reading += 1
        most = Math.max(most, reading)
        yield* Effect.yieldNow
        reading -= 1
        return {body: searchAnswer([])}
      })
    )
    await EffectTest.run({
      layer: Skills.layer,
      effect: reviewLedger({publish: false}).pipe(
        ledgerSettings({
          gh,
          settings: {LEDGER_REPOS: 'terzo-ai/cerebro, terzo-ai/atlas'},
        })
      ),
    })
    expect(gh.calls.map(call => variablesOf(call).q)).toHaveLength(2)
    expect(most).toBe(1)
  })
})

describe('a read that GitHub cut short', () => {
  test('a window with more pull requests than a search gives is named', async () => {
    const {stdout} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({
        routes: {
          graphql: () => {
            const {data} = searchAnswer([])
            return {body: {data: {search: {...data.search, issueCount: 1001}}}}
          },
        },
      }),
    })
    expect(stdout).toContain(
      "::warning title=Review ledger::terzo-ai/cerebro has 1001 pull requests in the window, and GitHub's search gives the ledger the first 1000."
    )
  })

  test('a pull request with more label events than one read holds is named', async () => {
    const node = searchNode(pull(1, []))
    const cut = {
      ...node,
      timelineItems: {pageInfo: {hasNextPage: true}, nodes: []},
    }
    const {stdout} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({routes: {graphql: () => ({body: searchAnswer([cut])})}}),
    })
    expect(stdout).toContain(
      '::warning title=Review ledger::https://github.com/terzo-ai/cerebro/pull/1 had a label added more than 50 times, and the ledger reads the first 50.'
    )
  })
})

describe('whose findings the ledger counts', () => {
  test("a person whose login is the bot's without [bot] is not the bot", async () => {
    const impostor = pull(1, [
      thread(1, {
        comments: [{...finding(), author: 'terzo-frontend-automation'}],
      }),
    ])
    const {exit} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({
        routes: {graphql: () => ({body: searchAnswer([impostor])})},
      }),
    })
    expect(Exit.isSuccess(exit) && exit.value.records).toEqual([])
  })
})

describe('a run with --publish and no write token', () => {
  test('fails before it writes, and never writes as the login of gh', async () => {
    const {exit, calls} = await EffectTest.run({
      layer: Skills.layer,
      effect: count({
        routes: {graphql: () => ({body: searchAnswer(FIXED)})},
        publish: true,
        settings: {WRITE_TOKEN: undefined},
      }),
    })
    expect(Exit.isFailure(exit)).toBe(true)
    expect(calls.map(call => requestOf(call))).toEqual(['graphql'])
  })
})
