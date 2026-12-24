import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Option, Schema} from 'effect'
import {TestConsole} from 'effect/testing'

import {
  ciJobs,
  INPUT,
  layerFor,
  PLAN_STEPS,
  REVIEWERS,
} from '../fixtures/ci-jobs.ts'
import {
  ALL_PASSED,
  headOf,
  NO_REPORT,
  reviewsIn,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Review} from '../modules/review/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

const {operator, job} = ciJobs(
  workflow({
    commentCleanup: CommentCleanup,
    codeReview: CodeReview,
    ruleChanges: workflowRuleChanges(RuleChanges),
    adrReview: adrReview(AdrReview),
  })
)

const RoundWorkflow = Schema.Struct({
  jobs: Schema.Struct({
    reviewers: Schema.Struct({
      steps: Schema.Array(
        Schema.Struct({
          with: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
        })
      ),
    }),
  }),
})

/** The Steps the Reviewers job of `agent-review.yml` selects. */
const reviewersJobSteps = Effect.fn('CiJobsCommandTest.reviewersJobSteps')(
  function* () {
    const read = yield* Files.readText(
      `${PackageRoot.path}/.github/workflows/agent-review.yml`
    )
    const parsed = read.pipe(
      Option.map(text => Bun.YAML.parse(text)),
      Option.getOrUndefined
    )
    const {jobs} = yield* Schema.decodeUnknownEffect(RoundWorkflow)(parsed)
    const run = jobs.reviewers.steps.find(
      step => step.with?.['run-id'] === 'reviewers'
    )
    return String(run?.with?.steps)
  }
)

/** Pull request 7 adds two commented lines to `a.ts`, opted into Comment Sicko. */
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

describe('the CI jobs of a Round', () => {
  test('plan and the Reviewers job each run their Steps and hand off, and publish posts the Round', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({calls, writes, seed}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        yield* job(cwd, 'plan', PLAN_STEPS, true)
        expect(calls).toEqual([])
        yield* job(cwd, 'reviewers', REVIEWERS, true)
        expect(calls).toHaveLength(5)
        yield* job(cwd, 'publish', 'verify,conclude,publish', false)
        const lines = (yield* TestConsole.logLines).flatMap(line =>
          String(line).split('\n')
        )
        expect(lines[0]).toMatch(
          /^Ran the selected Steps of code-review\. review-[a-z-]+ has no Step Record yet, so a later job runs it\.$/u
        )
        expect(lines.slice(1, 4)).toEqual([
          `Run folder: ${cwd}/.operator/runs/plan`,
          'Ran the selected Steps of code-review. verify has no Step Record yet, so a later job runs it.',
          `Run folder: ${cwd}/.operator/runs/reviewers`,
        ])
        expect(calls).toHaveLength(5)
        expect(reviewsIn(writes).map(({event}) => event)).toEqual(['APPROVE'])
      }),
    })
  })

  test('a Reviewer with no report fails the Reviewers job and publish holds the Round, until a re-run retries only it and publish posts one complete Round', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    const scripts: Record<string, unknown> = {'performance-reviewer': NO_REPORT}
    await EffectTest.runLive({
      layer: layerFor({calls, writes, seed, scripts}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        yield* job(cwd, 'plan', PLAN_STEPS, true)
        const failed = yield* job(cwd, 'reviewers', REVIEWERS, true).pipe(
          Effect.flip
        )
        expect(failed).toMatchObject({
          _tag: 'Review.ReviewersIncomplete',
          reviewers: [{reviewer: 'review-performance', reason: 'timeout'}],
        })
        const publish = 'verify,conclude,publish'
        const held = yield* job(cwd, 'publish', publish, false, {
          attempt: 1,
        }).pipe(Effect.flip)
        expect(held).toMatchObject({
          _tag: 'Review.RoundHeld',
          reviewers: ['review-performance'],
        })
        expect(writes).toEqual([])
        delete scripts['performance-reviewer']
        yield* job(cwd, 'reviewers-2', REVIEWERS, true)
        expect(calls.slice(5).map(({agent}) => agent)).toEqual([
          'performance-reviewer',
        ])
        yield* job(cwd, 'publish-2', publish, false, {attempt: 2})
        const reviews = reviewsIn(writes)
        expect(reviews.map(({event}) => event)).toEqual(['APPROVE'])
        expect(
          Option.getOrThrow(Review.readRoundMarker(reviews[0]?.body ?? ''))
            .reviewers
        ).toEqual(ALL_PASSED)
      }),
    })
  })

  test('on its last attempt publish posts a Reviewer that still has no record as not completed, and fails', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    const scripts = {'performance-reviewer': NO_REPORT}
    await EffectTest.runLive({
      layer: layerFor({calls, writes, seed, scripts}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        yield* job(cwd, 'plan', PLAN_STEPS, true)
        yield* job(cwd, 'reviewers', REVIEWERS, true).pipe(Effect.ignore)
        const failed = yield* job(
          cwd,
          'publish',
          'verify,conclude,publish',
          false,
          {
            attempt: Review.lastAttempt,
          }
        ).pipe(Effect.flip)
        expect(failed).toMatchObject({_tag: 'UserError'})
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('COMMENT')
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
            .reviewers['review-performance']
        ).toBe('failed')
      }),
    })
  })

  test('a mutation shard that left no record did not complete in publish, which posts the Round and holds the approval', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({
        calls,
        writes,
        seed,
        mutation: {'a.ts': {survivors: [], killed: 3}},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const input = {mutation: true}
        yield* job(cwd, 'plan', PLAN_STEPS, true, input)
        yield* job(cwd, 'reviewers', REVIEWERS, true, input)
        for (const shard of ['1/4', '3/4', '4/4'])
          yield* job(
            cwd,
            `mutation-${shard[0]}`,
            'verify,mutation-shard',
            true,
            {
              ...input,
              shard,
            }
          )
        yield* job(cwd, 'publish', 'verify,mutation,conclude,publish', false, {
          ...input,
          shard: '1/4',
        })
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('COMMENT')
        expect(review?.body).toContain('"mutation":"failed"')
      }),
    })
  })

  test("the Reviewers job's selection in agent-review.yml runs Comment Sicko for a project that opts in, and publish posts its findings", async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({
        calls,
        writes,
        seed,
        scripts: {
          'comment-sicko': {
            deletions: [{path: 'a.ts', text: '// adds one'}],
            keeps: [],
            flags: [],
          },
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* commented
        seed.head = yield* headOf(cwd)
        yield* job(cwd, 'plan', PLAN_STEPS, true)
        const steps = yield* reviewersJobSteps()
        yield* job(cwd, 'reviewers', steps, true)
        expect(calls).toHaveLength(6)
        yield* job(cwd, 'publish', 'verify,mutation,conclude,publish', false, {
          shard: '1/4',
        })
        expect(calls).toHaveLength(6)
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('APPROVE')
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
            .reviewers
        ).toEqual({...ALL_PASSED, 'comment-sicko': 'findings'})
      }),
    })
  })

  test('a publish with no plan record fails and posts nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: layerFor({calls, writes, seed: {}}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const error = yield* job(
          cwd,
          'publish',
          'verify,conclude,publish',
          false
        ).pipe(Effect.flip)
        expect(error).toMatchObject({_tag: 'Workflow.StepRecordMissing'})
        expect(writes).toEqual([])
      }),
    })
  })

  test('--hand-off needs --steps', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: layerFor({calls, writes, seed: {}}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const error = yield* operator({
          cwd,
          argv: ['code-review', '--input', INPUT, '--hand-off'],
        }).pipe(Effect.flip)
        expect('errors' in error ? error.errors[0]?.message : error).toBe(
          '--hand-off ends the run after the Steps --steps selects, so it needs --steps.'
        )
      }),
    })
  })

  test('with all four mutation shards recorded, the same publish approves, and the marker says passed', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({
        calls: [],
        writes,
        seed,
        mutation: {'a.ts': {survivors: [], killed: 3}},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const input = {mutation: true}
        yield* job(cwd, 'plan', PLAN_STEPS, true, input)
        yield* job(cwd, 'reviewers', REVIEWERS, true, input)
        for (const shard of ['1/4', '2/4', '3/4', '4/4'])
          yield* job(
            cwd,
            `mutation-${shard[0]}`,
            'verify,mutation-shard',
            true,
            {...input, shard}
          )
        const published = yield* job(
          cwd,
          'publish',
          'verify,mutation,conclude,publish',
          false,
          {...input, shard: '1/4'}
        ).pipe(Effect.exit)
        expect(Exit.isSuccess(published)).toBe(true)
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('APPROVE')
        expect(review?.body).toContain('"mutation":"passed"')
      }),
    })
  })
})
