import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'
import type {RoundContext} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  ALL_PASSED,
  BLOCKER,
  LISTED,
  botRound,
  conversationOf,
  headOf,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {AUTHOR} from '../fixtures/review-markers.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Sha} from '../modules/git/main.ts'
import {CodeReview} from './code-review.ts'

interface RunRoundInput {
  readonly cwd: string
  readonly round: RoundContext
  readonly steps?: readonly string[]
}

/** Runs the code-review Workflow as a Round on pull request 7 of `cwd`. */
function runRound(input: RunRoundInput) {
  const {cwd, round, steps} = input
  return runSelected({
    definition: CodeReview,
    input: {target: {_tag: 'PullRequest', number: 7}, round},
    cwd,
    ...(steps === undefined ? {} : {steps}),
  })
}

describe('needs-human on a Round', () => {
  test('a label a person added holds the approval, and the bot leaves it', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {
      current: conversationOf({
        labels: ['needs-human'],
        labelEvents: [{label: 'needs-human', actor: AUTHOR}],
      }),
    }
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, seed, author: LISTED}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        yield* runRound({cwd, round: roundOf(7001)})
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('COMMENT')
        expect(review?.body).toContain('because it has `needs-human`')
        expect(writes.map(({_tag}) => _tag)).toEqual(['Review'])
      }),
    })
  })

  test('Round five with an open blocker adds needs-human, asks the team, and stops the Rounds', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        seed,
        scripts: {'correctness-reviewer': {findings: [BLOCKER]}},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const head = yield* headOf(cwd)
        const earlier = yield* botRound({
          id: 4,
          state: 'CHANGES_REQUESTED',
          marker: {
            round: 4,
            commit: Sha.make('dead'.repeat(10)),
            reviewers: ALL_PASSED,
            openBlockers: 1,
            run: 7004,
          },
        })
        seed.current = conversationOf({reviews: [earlier]})
        seed.head = head
        const run = yield* runRound({cwd, round: roundOf(7005)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', round: 5, event: 'COMMENT'},
        })
        expect(writes).toContainEqual({
          _tag: 'Labels',
          input: {cwd, number: 7, labels: ['needs-human']},
        })
        expect(writes).toContainEqual({
          _tag: 'RequestTeam',
          input: {cwd, number: 7, team: 'frontend'},
        })
        const [review] = reviewsIn(writes)
        expect(review?.body).toContain('@terzo-ai/frontend, please review it.')
        expect(review?.body).toContain('so the Rounds stop here')
      }),
    })
  })

  test('after Round five with an open blocker, no Round runs', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, seed}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const earlier = yield* botRound({
          id: 5,
          state: 'COMMENTED',
          marker: {
            round: 5,
            commit: Sha.make('dead'.repeat(10)),
            reviewers: ALL_PASSED,
            openBlockers: 1,
            run: 7005,
          },
        })
        seed.current = conversationOf({reviews: [earlier]})
        const run = yield* runRound({cwd, round: roundOf(7006)})
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {_tag: 'RoundLimit', round: 5},
        })
        expect(calls).toEqual([])
        expect(writes).toEqual([])
      }),
    })
  })
})

describe('approval on a Round', () => {
  test("a clean Round by an author on the list approves, and then dismisses the bot's earlier request for changes", async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, seed, author: 'FVeracoechea'}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const earlier = yield* botRound({
          id: 1,
          state: 'CHANGES_REQUESTED',
          marker: {
            round: 1,
            commit: Sha.make('dead'.repeat(10)),
            reviewers: ALL_PASSED,
            openBlockers: 1,
            run: 7001,
          },
        })
        seed.current = conversationOf({reviews: [earlier]})
        yield* runRound({cwd, round: roundOf(7002)})
        expect(writes.map(({_tag}) => _tag)).toEqual([
          'Review',
          'DismissReview',
        ])
        expect(reviewsIn(writes)[0]?.event).toBe('APPROVE')
        expect(writes[1]).toMatchObject({input: {review: 1}})
      }),
    })
  })

  test.each([
    [
      'an author off the list',
      AUTHOR,
      true,
      'its author is not on the approval list',
    ],
    ['approval off', LISTED, false, 'approval is off'],
  ])(
    '%s gets a comment, and the body says why',
    async (_, author, approval, why) => {
      const calls: RunInput<ReportSchema>[] = []
      const writes: TestWrite[] = []
      const seed: Seed = {}
      await EffectTest.runLive({
        layer: roundLayer({calls, writes, seed, author}),
        effect: Effect.gen(function* () {
          const cwd = yield* pulled
          seed.head = yield* headOf(cwd)
          yield* runRound({cwd, round: roundOf(7001, {approval})})
          const [review] = reviewsIn(writes)
          expect(review?.event).toBe('COMMENT')
          expect(review?.body).toContain(why)
        }),
      })
    }
  )

  test('a head that moved while the Round ran is not approved, and the body says why', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, author: LISTED}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* runRound({cwd, round: roundOf(7001)})
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('COMMENT')
        expect(review?.body).toContain(
          'moved to `fffffff` while this Round ran'
        )
      }),
    })
  })
})
