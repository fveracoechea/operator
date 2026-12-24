import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {ciJobs, layerFor, PLAN_STEPS, REVIEWERS} from '../fixtures/ci-jobs.ts'
import {headOf, reviewsIn} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

const {job} = ciJobs(
  workflow({
    commentCleanup: CommentCleanup,
    codeReview: CodeReview,
    ruleChanges: workflowRuleChanges(RuleChanges),
    adrReview: adrReview(AdrReview),
  })
)

describe("the CI jobs of a Round, with a mutation shard's records", () => {
  test('publish admits only mutation-shard records from the folder of the shards, so a Reviewer record in it does not stand in for a Reviewer that did not complete', async () => {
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
        const records = `${cwd}/.operator/step-records`
        const shards = yield* Files.tempFolder
        const onDisk = Effect.provide(Layer.fresh(Workflow.layer))
        yield* job(cwd, 'plan', PLAN_STEPS, true, input).pipe(onDisk)
        const planned = yield* Files.glob({cwd: records, pattern: '*.json'})
        yield* job(cwd, 'reviewers', REVIEWERS, true, input).pipe(onDisk)
        for (const shard of ['1/4', '2/4', '3/4', '4/4'])
          yield* job(
            cwd,
            `mutation-${shard[0]}`,
            'verify,mutation-shard',
            true,
            {...input, shard}
          ).pipe(onDisk)
        const names = yield* Files.glob({cwd: records, pattern: '*.json'})
        const texts = yield* Effect.forEach(
          names.filter(name => !planned.includes(name)),
          name =>
            Files.readText(`${records}/${name}`).pipe(
              Effect.map(text => ({name, text: Option.getOrThrow(text)}))
            ),
          {concurrency: 1}
        )
        const moved = texts.filter(stored =>
          /"step": "(?:mutation-shard|review-performance)"/u.test(stored.text)
        )
        expect(moved).toHaveLength(5)
        yield* Effect.forEach(
          moved,
          Effect.fnUntraced(function* (stored) {
            yield* Files.writeText({
              path: `${shards}/${stored.name}`,
              text: stored.text,
            })
            yield* Files.remove(`${records}/${stored.name}`)
          }),
          {concurrency: 1}
        )
        const failed = yield* job(
          cwd,
          'publish',
          'verify,mutation,conclude,publish',
          false,
          {
            ...input,
            shard: '1/4',
            attempt: Review.lastAttempt,
            admit: `mutation-shard=${shards}`,
          }
        ).pipe(onDisk, Effect.flip)
        expect(failed).toMatchObject({_tag: 'UserError'})
        const [review] = reviewsIn(writes)
        const marker = Option.getOrThrow(
          Review.readRoundMarker(review?.body ?? '')
        )
        expect(marker.reviewers['review-performance']).toBe('failed')
        expect(review?.body).toContain('"mutation":"passed"')
      }),
    })
  })

  test('a shard job that stops early records the survivors it found, and publish admits the record, requests changes on them and still says the shard did not complete', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: layerFor({
        calls: [],
        writes,
        seed,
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
          'b.ts': {fails: 'b.ts ran out of time'},
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        seed.head = yield* headOf(cwd)
        const input = {mutation: true, shard: '1/1'}
        const records = `${cwd}/.operator/step-records`
        const shards = yield* Files.tempFolder
        const onDisk = Effect.provide(Layer.fresh(Workflow.layer))
        yield* job(cwd, 'plan', PLAN_STEPS, true, input).pipe(onDisk)
        yield* job(cwd, 'reviewers', REVIEWERS, true, input).pipe(onDisk)
        const before = yield* Files.glob({cwd: records, pattern: '*.json'})
        yield* job(
          cwd,
          'mutation-1',
          'verify,mutation-shard',
          true,
          input
        ).pipe(onDisk)
        const after = yield* Files.glob({cwd: records, pattern: '*.json'})
        yield* Effect.forEach(
          after.filter(name => !before.includes(name)),
          Effect.fnUntraced(function* (name) {
            const text = yield* Files.readText(`${records}/${name}`)
            yield* Files.writeText({
              path: `${shards}/${name}`,
              text: Option.getOrThrow(text),
            })
            yield* Files.remove(`${records}/${name}`)
          }),
          {concurrency: 1}
        )
        yield* job(cwd, 'publish', 'verify,mutation,conclude,publish', false, {
          ...input,
          admit: `mutation-shard=${shards}`,
        }).pipe(onDisk)
        const [review] = reviewsIn(writes)
        expect(review?.event).toBe('REQUEST_CHANGES')
        expect(review?.body).toContain('1 mutation survivor to kill')
        expect(review?.body).toContain('did not complete: b.ts ran out of time')
        expect(review?.body).toContain('"mutation":"failed"')
      }),
    })
  })
})
