import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {PostReviewInput} from '../modules/github/main.ts'
import type {Approver} from '../modules/review/main.ts'
import type {RunId} from '../modules/workflow/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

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

/** Runs the code-review Workflow on pull request 7 of the clone in `cwd`. */
const reviewPull = Effect.fn('CodeReviewApprovalTest.reviewPull')(function* (
  cwd: string
) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({
      definition: CodeReview,
      input: {target: {_tag: 'PullRequest', number: 7}},
    })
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
const continuePull = Effect.fn('CodeReviewApprovalTest.continuePull')(
  function* (input: ContinueInput) {
    const {cwd, runId, approval} = input
    const workflow = yield* Workflow
    return yield* workflow
      .continueRun({definition: CodeReview, runId})
      .pipe(
        Effect.map(Workflow.finished),
        Effect.provideService(Workflow.Directory, cwd),
        Effect.provideService(Review.Approval, approval)
      )
  }
)

/** The ids of a run's draft, blocker first, when it awaits approval. */
const idsOf = Effect.fn('CodeReviewApprovalTest.idsOf')(function* (
  result: typeof CodeReview.result.Type
) {
  if (result._tag !== 'AwaitingApproval')
    return yield* Effect.die(new Error(`the run ended ${result._tag}`))
  return result.draft.comments.map(({fingerprint}) => fingerprint)
})

describe('CodeReview --continue', () => {
  test('approves in the terminal with no Reviewer run again: keeps, drops and edits, then posts', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        calls.length = 0
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputText('Return x + y.\n')
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        const run = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: PROMPT,
        })
        expect(calls).toEqual([])
        expect(run.result._tag).toBe('Published')
        expect(posted).toHaveLength(1)
        expect(posted[0]?.review.event).toBe('REQUEST_CHANGES')
        expect(posted[0]?.review.comments).toEqual([
          {path: 'a.ts', line: 2, body: 'Return x + y.'},
        ])
      }),
    })
  })

  test('applies a decision given for it, as publish_review gives one', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        const run = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: decided({keep: ids.slice(1)}),
        })
        expect(run.result).toMatchObject({
          _tag: 'Published',
          published: {event: 'APPROVE', comments: 1},
        })
        expect(posted[0]?.review.comments.map(({path}) => path)).toEqual([
          'b.tsx',
        ])
      }),
    })
  })

  test('replays an approval and a post already made, so continuing again posts nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const ids = yield* idsOf(first.result)
        const approval = decided({keep: ids})
        const once = yield* continuePull({cwd, runId: first.runId, approval})
        const twice = yield* continuePull({cwd, runId: first.runId, approval})
        expect(posted).toHaveLength(1)
        expect(twice.result).toEqual(once.result)
      }),
    })
  })

  test('posts nothing and fails when the pull request head moved after the draft', async () => {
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
        expect(error).toMatchObject({_tag: 'Review.HeadMoved', number: 7})
        expect(error.message).toContain(
          'Run the review again: operator workflow code-review --pr 7 --records fresh'
        )
        expect(posted).toEqual([])
      }),
    })
  })

  test('keeps awaiting approval with no way to approve', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const first = yield* reviewPull(cwd)
        const again = yield* continuePull({
          cwd,
          runId: first.runId,
          approval: {_tag: 'Await'},
        })
        expect(again.result._tag).toBe('AwaitingApproval')
        expect(posted).toEqual([])
      }),
    })
  })
})
