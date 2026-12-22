import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'
import type {RoundContext} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  BLOCKER,
  LISTED,
  NO_REPORT,
  headOf,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitHub} from '../modules/github/main.ts'
import {Review} from '../modules/review/main.ts'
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

describe('a Round replayed in CI jobs', () => {
  test('a publish selection replays every other Step strictly and reads the pull request live', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const reads = {count: 0}
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, reads, seed, author: LISTED}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const reviewed = yield* runRound({
          cwd,
          round: roundOf(7001),
          steps: [
            'snapshot',
            'gate',
            'pull-state',
            'plan',
            ...Review.roster.map(({id}) => id),
            'verify',
          ],
        }).pipe(Effect.flip)
        expect(reviewed).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'conclude',
        })
        expect(calls).toHaveLength(5)
        const github = yield* GitHub
        yield* github.addLabels({cwd, number: 7, labels: ['needs-human']})
        const before = reads.count
        const published = yield* runRound({
          cwd,
          round: roundOf(7001),
          steps: ['conclude', 'publish'],
        })
        expect(calls).toHaveLength(5)
        expect(reads.count).toBe(before + 1)
        expect(published.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', round: 1, event: 'APPROVE'},
        })
        expect(writes.map(({_tag}) => _tag)).toEqual([
          'Labels',
          'RemoveLabel',
          'Review',
        ])
      }),
    })
  })

  test('a publish whose Reviewer records are missing fails and posts nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({calls, writes}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const error = yield* runRound({
          cwd,
          round: roundOf(7001),
          steps: ['conclude', 'publish'],
        }).pipe(Effect.flip)
        expect(error).toMatchObject({_tag: 'Workflow.StepRecordMissing'})
        expect(calls).toEqual([])
        expect(writes).toEqual([])
      }),
    })
  })

  test('a re-run of a Round that is already on the pull request posts nothing more', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        scripts: {'correctness-reviewer': {findings: [BLOCKER]}},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* runRound({cwd, round: roundOf(7001)})
        const again = yield* runRound({cwd, round: roundOf(7001)})
        expect(again.result).toEqual({
          _tag: 'Round',
          published: {_tag: 'AlreadyPosted', round: 1},
        })
        expect(reviewsIn(writes)).toHaveLength(1)
        expect(calls).toHaveLength(5)
      }),
    })
  })
})

describe('a Round whose Reviewers did not all complete', () => {
  test('no Reviewer completing is refused with no Round marker, so it takes no Round number, and once per head', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const scripts = Object.fromEntries(
      Review.agents.map(({id}) => [id, NO_REPORT])
    )
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, scripts}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* runRound({cwd, round: roundOf(7001)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Refused'},
        })
        const [refusal] = reviewsIn(writes)
        expect(refusal?.event).toBe('COMMENT')
        expect(Review.readRoundMarker(refusal?.body ?? '')).toEqual(
          Option.none()
        )
        expect(
          Option.isSome(Review.readRefusalMarker(refusal?.body ?? ''))
        ).toBe(true)
        const again = yield* runRound({cwd, round: roundOf(7002)})
        expect(again.result).toEqual({
          _tag: 'Round',
          published: {_tag: 'AlreadyPosted'},
        })
        expect(reviewsIn(writes)).toHaveLength(1)
      }),
    })
  })

  test('one Reviewer with no report holds the approval, fails in the marker, and is named in the body', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        author: LISTED,
        scripts: {'performance-reviewer': NO_REPORT},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* runRound({cwd, round: roundOf(7001)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', event: 'COMMENT', incomplete: 1},
        })
        const [review] = reviewsIn(writes)
        expect(review?.body).toContain('because a Reviewer did not complete')
        expect(review?.body).toContain('- Performance: timeout')
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
            .reviewers['review-performance']
        ).toBe('failed')
      }),
    })
  })
})
