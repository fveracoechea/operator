import type {Scripts, Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  headOf,
  LISTED,
  NO_REPORT,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Review} from '../modules/review/main.ts'
import {CodeReview} from './code-review.ts'

/** Pull request 7 adds a commented line to `a.ts`, opted into Comment Sicko. */
const commented = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"reviewers": ["comment-sicko"]}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const a = 1\\n// adds one\\nexport const total = a + 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

const PLAN = ['snapshot', 'gate', 'pull-state', 'plan']

const FIVE = Review.roster.map(({id}) => id)

const PUBLISH = ['verify', 'conclude', 'publish']

interface JobInput {
  readonly cwd: string
  readonly steps: readonly string[]
  readonly attempt?: number
}

/** One CI job of a Round on pull request 7: a selection, and the attempt. */
function job(input: JobInput) {
  const {cwd, steps, attempt} = input
  const round = roundOf(7001, attempt === undefined ? {} : {attempt})
  return runSelected({
    definition: CodeReview,
    input: {target: {_tag: 'PullRequest', number: 7}, round},
    cwd,
    steps,
  })
}

interface Recorded {
  readonly writes: TestWrite[]
  readonly seed: Seed
  readonly scripts?: Scripts
}

function layerFor(recorded: Recorded) {
  const calls: RunInput<ReportSchema>[] = []
  return roundLayer({...recorded, calls, author: LISTED})
}

describe('a Round whose opt-in Reviewer did not complete, in CI jobs', () => {
  test('Comment Sicko with no report does not fail the Reviewers job, hold the Round or fail the publish job', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({writes, seed, scripts: {'comment-sicko': NO_REPORT}}),
      effect: Effect.gen(function* () {
        const cwd = yield* commented
        seed.head = yield* headOf(cwd)
        const reviewers = yield* job({
          cwd,
          steps: [...PLAN, ...FIVE, 'comment-sicko'],
        }).pipe(Effect.flip)
        expect(reviewers).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'verify',
        })
        const {result} = yield* job({cwd, steps: PUBLISH, attempt: 1})
        expect(result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', event: 'APPROVE', incomplete: 0},
        })
        expect(reviewsIn(writes).map(({event}) => event)).toEqual(['APPROVE'])
      }),
    })
  })

  test('Comment Sicko with no Step Record does not hold the Round on its first attempt', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({writes, seed}),
      effect: Effect.gen(function* () {
        const cwd = yield* commented
        seed.head = yield* headOf(cwd)
        yield* job({cwd, steps: [...PLAN, ...FIVE]}).pipe(Effect.ignore)
        const {result} = yield* job({cwd, steps: PUBLISH, attempt: 1})
        expect(result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', event: 'APPROVE', incomplete: 0},
        })
      }),
    })
  })
})

describe('a Round held for one of the five', () => {
  test('publish holds a Reviewer with no Step Record on attempt 2, and posts it as not completed on attempt 3', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({
        writes,
        seed,
        scripts: {'performance-reviewer': NO_REPORT},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const reviewers = yield* job({cwd, steps: [...PLAN, ...FIVE]}).pipe(
          Effect.flip
        )
        expect(reviewers).toMatchObject({
          _tag: 'Review.ReviewersIncomplete',
          reviewers: [{reviewer: 'review-performance'}],
        })
        const held = yield* job({cwd, steps: PUBLISH, attempt: 2}).pipe(
          Effect.flip
        )
        expect(held).toMatchObject({
          _tag: 'Review.RoundHeld',
          reviewers: ['review-performance'],
          attempt: 2,
          last: 3,
        })
        expect(writes).toEqual([])
        const {result} = yield* job({cwd, steps: PUBLISH, attempt: 3})
        expect(result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', event: 'COMMENT', incomplete: 1},
        })
        expect(reviewsIn(writes)).toHaveLength(1)
      }),
    })
  })
})
