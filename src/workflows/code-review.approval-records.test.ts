import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {PostReviewInput} from '../modules/github/main.ts'
import type {Approver} from '../modules/review/main.ts'
import type {RunId} from '../modules/workflow/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  decided,
  layerWith,
  PROMPT,
  pulled,
  pushed,
} from '../fixtures/code-review.ts'
import {TestTerminal} from '../fixtures/test-terminal.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

const INPUT = {target: {_tag: 'PullRequest', number: 7}} as const

/** Every Step of a review but the Approval Step. */
const ALL_BUT_APPROVAL = [
  'snapshot',
  'gate',
  'plan',
  ...Review.roster.map(({id}) => id),
  'verify',
  'conclude',
  'publish',
]

/** Runs the code-review Workflow on pull request 7 of the clone in `cwd`. */
const reviewPull = Effect.fn('CodeReviewRecordsTest.reviewPull')(function* (
  cwd: string
) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: CodeReview, input: INPUT})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd)
    )
})

interface ContinueInput {
  readonly cwd: string
  readonly runId: RunId
  readonly approval: Approver
}

/** Continues a run with the approval `--continue` would set. */
const continuePull = Effect.fn('CodeReviewRecordsTest.continuePull')(function* (
  input: ContinueInput
) {
  const {cwd, runId, approval} = input
  const workflow = yield* Workflow
  return yield* workflow
    .continueRun({definition: CodeReview, runId})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(Review.Approval, approval)
    )
})

/** The ids of a run's draft, blocker first, when it awaits approval. */
const idsOf = Effect.fn('CodeReviewRecordsTest.idsOf')(function* (
  result: typeof CodeReview.result.Type
) {
  if (result._tag !== 'AwaitingApproval')
    return yield* Effect.die(new Error(`the run ended ${result._tag}`))
  return result.draft.comments.map(({fingerprint}) => fingerprint)
})

describe('CodeReview approval and publish records', () => {
  test('posts the text of an edit as plain text, so it mentions nobody and closes nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        const blocker =
          ids[0] ?? (yield* Effect.die(new Error('the draft has no finding')))
        yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({
            keep: [blocker],
            edits: [
              {id: blocker, body: '@ana fixes #1,\nsee [x](http://e.io)'},
            ],
          }),
        })
        expect(posted[0]?.review.comments.map(({body}) => body)).toEqual([
          '&#64;ana fixes &#35;1, see \\[x\\](http\\://e.io)',
        ])
      }),
    })
  })

  test('posts one review for a commit, so a second, different decision posts nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        const once = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({keep: ids}),
        })
        const twice = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({keep: [], event: 'APPROVE'}),
        })
        expect(posted).toHaveLength(1)
        expect(twice.result).toEqual(once.result)
      }),
    })
  })

  test('never replays an approval on another commit, though the draft is the same', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        yield* continuePull({cwd, runId: first.runId, approval: PROMPT})
        yield* pushed(cwd)
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: CodeReview, input: INPUT})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd),
            Effect.provideService(Review.Approval, PROMPT),
            Effect.provideService(Workflow.Records, 'fresh'),
            Effect.provideService(
              Workflow.Steps,
              Option.some(ALL_BUT_APPROVAL)
            ),
            Effect.flip
          )
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'approval',
        })
        expect(posted).toHaveLength(1)
      }),
    })
  })

  test('reviews the new head once the developer runs again with fresh records, as a moved head says to', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        yield* pushed(cwd)
        const error = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({keep: ids}),
        }).pipe(Effect.flip)
        expect(error.message).toEndWith(
          'Run the review again: operator workflow code-review --pr 7 --records fresh'
        )
        const again = yield* reviewPull(cwd).pipe(
          Effect.provideService(Workflow.Records, 'fresh')
        )
        const published = yield* continuePull({
          cwd,
          runId: again.runId,
          approval: decided({keep: ids}),
        })
        expect(published.result._tag).toBe('Published')
        expect(posted).toHaveLength(1)
      }),
    })
  })

  test('a new run after a push snapshots the new head with no records flag, and continuing a run still replays its own snapshot', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        yield* pushed(cwd)
        const again = yield* reviewPull(cwd)
        const published = yield* continuePull({
          cwd,
          runId: again.runId,
          approval: decided({keep: ids}),
        })
        expect(published.result._tag).toBe('Published')
        expect(posted).toHaveLength(1)
        const stale = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({keep: ids}),
        }).pipe(Effect.flip)
        expect(stale).toMatchObject({_tag: 'Review.HeadMoved'})
      }),
    })
  })
})
