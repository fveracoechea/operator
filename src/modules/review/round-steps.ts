import type {Snapshot} from '../review-target/main.ts'
import type {ConcludeRoundInput} from './conclude-round.ts'
import type {PublishRoundInput} from './publish-round.ts'
import type {RoundContext, Settings} from './schemas.ts'
import type {StepsInput} from './steps.ts'

import {Effect} from 'effect'

import {ReviewTarget} from '../review-target/main.ts'
import {Workflow} from '../workflow/main.ts'
import {holdRound} from './hold.ts'
import {Plan, PullState, RoundOutcome, RoundPublished} from './schemas.ts'

/**
 * The pull request whose Round state the bot reads once, and every later CI job
 * replays.
 */
export interface PullStateStepInput {
  readonly number: number
  readonly round: RoundContext
}

export interface PlanRoundStepInput {
  readonly snapshot: Snapshot
  readonly settings: Settings
  readonly state: PullState
}

/**
 * What a Round concludes on, beside a live read of the pull request, never a
 * record, so a publish job sees the answers, labels and Rounds posted since
 * the plan; the Step gives no outcome once the Rounds reached their limit.
 */
export interface ConcludeRoundStepInput extends Omit<
  ConcludeRoundInput,
  'live'
> {
  readonly number: number
}

export function roundSteps(input: StepsInput) {
  const {review} = input

  const pullState = Effect.fn('Review.pullStateStep')(function* (
    stepInput: PullStateStepInput
  ) {
    const {number, round} = stepInput
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    return yield* workflow.step(
      {
        name: 'pull-state',
        input: {number, run: round.run, bot: round.bot},
        success: PullState,
        version: 1,
      },
      review.readPullState({cwd, number, bot: round.bot})
    )
  })

  const planRound = Effect.fn('Review.planRoundStep')(function* (
    stepInput: PlanRoundStepInput
  ) {
    const {snapshot, settings, state} = stepInput
    const {head, base} = snapshot
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    const files = ReviewTarget.filesOf(snapshot)
    return yield* workflow.step(
      {
        name: 'plan',
        input: {head, base, settings, state},
        success: Plan,
        version: 1,
      },
      review.planRound({cwd, files, settings, state, head, base})
    )
  })

  const concludeRound = Effect.fn('Review.concludeRoundStep')(function* (
    stepInput: ConcludeRoundStepInput
  ) {
    const {number, round, head, verified, incomplete, context} = stepInput
    const {mutation} = stepInput
    yield* Effect.fromResult(holdRound({incomplete, context}))
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    const live = yield* review.readLiveRound({cwd, number, bot: context.bot})
    const concluded = {
      round,
      head,
      verified,
      incomplete,
      live,
      context,
      ...(mutation === undefined ? {} : {mutation}),
    }
    return yield* workflow
      .step(
        {name: 'conclude', input: concluded, success: RoundOutcome, version: 1},
        review.concludeRound(concluded)
      )
      .pipe(Effect.catchTag('Review.InvalidTransition', () => Effect.undefined))
  })

  const publishRound = Effect.fn('Review.publishRoundStep')(function* (
    stepInput: Omit<PublishRoundInput, 'cwd'>
  ) {
    const {number, head, outcome, context} = stepInput
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    return yield* workflow.step(
      {
        name: 'publish',
        input: {number, head, outcome},
        success: RoundPublished,
        version: 1,
      },
      review.publishRound({cwd, number, head, outcome, context})
    )
  })

  return {
    pullStateStep: pullState,
    planRoundStep: planRound,
    concludeRoundStep: concludeRound,
    publishRoundStep: publishRound,
  }
}
