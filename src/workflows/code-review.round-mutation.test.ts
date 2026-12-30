import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'
import type {TestUnits} from '../modules/mutation-testing/main.ts'
import type {RoundMarker} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  ALL_PASSED,
  botRound,
  conversationOf,
  headOf,
  LISTED,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Sha} from '../modules/git/main.ts'
import {CodeReview} from './code-review.ts'

/**
 * A clone where pull request 7 adds `a.ts` line 2 in its first commit, tagged
 * `first`, and `b.ts` in its second.
 */
function twoCommits(settings = '{}') {
  return GitTest.clone([
    'mkdir -p .github',
    `printf '%s' '${settings}' > .github/agent-review.json`,
    "printf 'a1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
    'git switch -q -c feature',
    "printf 'a1\\na2\\n' > a.ts",
    'git add -A',
    'git commit -q -m first',
    'git tag first',
    "printf 'b1\\n' > b.ts",
    'git add -A',
    'git commit -q -m second',
    'git update-ref refs/pull/7/head HEAD',
    'git switch -q main',
  ])
}

const SURVIVOR = {
  line: 2,
  mutator: 'ArithmeticOperator',
  original: 'x - y',
  replacement: 'x + y',
}

interface RoundWithInput {
  readonly mutation: TestUnits
  readonly settings?: string
}

async function roundWith(input: RoundWithInput) {
  const {mutation, settings} = input
  const calls: RunInput<ReportSchema>[] = []
  const writes: TestWrite[] = []
  const seed: Seed = {}
  await EffectTest.runLive({
    layer: roundLayer({calls, writes, seed, author: LISTED, mutation}),
    effect: Effect.gen(function* () {
      const cwd = yield* settings === undefined ? pulled : twoCommits(settings)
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
  return review
}

describe('mutation testing in a Round', () => {
  test.each([
    [false, 'APPROVE', 'survivors'],
    [true, 'COMMENT', 'failed'],
  ] as const)(
    'advisory survivors remain in the Round; interrupted: %s',
    async (interrupted, event, marker) => {
      const review = await roundWith({
        mutation: {
          'a.ts': {survivors: [SURVIVOR]},
          ...(interrupted ? {'b.ts': {fails: 'b.ts ran out of time'}} : {}),
        },
        settings: '{"mutation-enforcement":"advisory"}',
      })
      expect(review?.event).toBe(event)
      expect(review?.body).toContain('a.ts:2: survived:')
      expect(review?.body).toContain(`"mutation":"${marker}"`)
      if (interrupted)
        expect(review?.body).toContain('did not complete: b.ts ran out of time')
    }
  )

  test('a survivor requests changes with no Reviewer blocker, and the marker says survivors', async () => {
    const review = await roundWith({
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
      },
    })
    expect(review?.event).toBe('REQUEST_CHANGES')
    expect(review?.body).toContain(
      '0 blockers to fix, and 1 mutation survivor to kill.'
    )
    expect(review?.body).toContain('🧬 Mutation testing: 1 survivor (focused).')
    expect(review?.body).toContain('"mutation":"survivors"')
  })

  test('a unit that did not finish holds the approval, and the marker says failed', async () => {
    const review = await roundWith({
      mutation: {'a.ts': {fails: 'Stryker exited 1'}},
    })
    expect(review?.event).toBe('COMMENT')
    expect(review?.body).toContain('because mutation testing did not complete.')
    expect(review?.body).toContain('"mutation":"failed"')
  })

  test('with no survivor the Round approves, and the marker says passed', async () => {
    const review = await roundWith({
      mutation: {'a.ts': {survivors: [], killed: 3}},
    })
    expect(review?.event).toBe('APPROVE')
    expect(review?.body).toContain(
      '🧬 Mutation testing: 0 survivors (focused).'
    )
    expect(review?.body).toContain('"mutation":"passed"')
  })

  test.each([
    ['broad', 'APPROVE'],
    ['focused', 'REQUEST_CHANGES'],
    [undefined, 'REQUEST_CHANGES'],
  ] as const)(
    'after a %s pass, broad review only reuses a known broad baseline',
    async (previous, event) => {
      const calls: RunInput<ReportSchema>[] = []
      const writes: TestWrite[] = []
      const seed: Seed = {}
      const first = {current: ''}
      function project(since: string | undefined): TestUnits {
        return since === first.current
          ? {'b.ts': {survivors: [], killed: 1}}
          : {'a.ts': {survivors: [SURVIVOR]}, 'b.ts': {survivors: []}}
      }
      await EffectTest.runLive({
        layer: roundLayer({
          calls,
          writes,
          seed,
          author: LISTED,
          mutation: project,
        }),
        effect: Effect.gen(function* () {
          const cwd = yield* twoCommits('{"mutation-selection":"broad"}')
          seed.head = yield* headOf(cwd)
          first.current = yield* GitTest.shell({
            cwd,
            script: 'git rev-parse first',
          })
          const marker: RoundMarker = {
            round: 1,
            commit: Sha.make(first.current),
            reviewers: ALL_PASSED,
            openBlockers: 0,
            mutation: 'passed',
            ...(previous === undefined ? {} : {mutationSelection: previous}),
            run: 7001,
          }
          const earlier = yield* botRound({id: 1, state: 'APPROVED', marker})
          seed.current = conversationOf({reviews: [earlier]})
          yield* runSelected({
            definition: CodeReview,
            input: {
              target: {_tag: 'PullRequest', number: 7},
              round: roundOf(7002),
              ci: {'mutation-testing': true},
            },
            cwd,
          })
        }),
      })
      const [review] = reviewsIn(writes)
      expect(review?.event).toBe(event)
      if (event === 'APPROVE')
        expect(review?.body).not.toContain('a.ts:2: survived:')
      else expect(review?.body).toContain('a.ts:2: survived:')
      expect(review?.body).toContain('"mutationSelection":"broad"')
    }
  )
})
