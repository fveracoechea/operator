import type {FileRanges, GitShape, Sha} from '../git/main.ts'
import type {
  ReviewTargetShape,
  SnapshotInput,
  Worktrees,
} from '../review-target/main.ts'
import type {ConcludeInput} from './conclude.ts'
import type {GateInput} from './gate.ts'
import type {ReviewShape} from './main.ts'
import type {ReviewEvent, RoundContext, Settings} from './schemas.ts'

import {Effect, Option, Schema} from 'effect'

import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {ReviewTarget, Snapshot} from '../review-target/main.ts'
import {Workflow} from '../workflow/main.ts'
import {applyDecision} from './approve.ts'
import {ReviewersIncomplete} from './errors.ts'
import {recordGateStop, stopReason} from './gate.ts'
import {NO_RECORD} from './hold.ts'
import {mutationSteps} from './mutation-steps.ts'
import {agentOf, isOptIn} from './roster.ts'
import {roundSteps} from './round-steps.ts'
import {
  ApprovedReview,
  Gate,
  Plan,
  Published,
  ReviewDraft,
  ReviewerReport,
  ReviewerState,
  Verified,
} from './schemas.ts'
import {Approval, withCi} from './settings.ts'

/** The operations of the module that a Step runs. */
type Operation =
  | 'settings'
  | 'gate'
  | 'plan'
  | 'review'
  | 'verifyReports'
  | 'conclude'
  | 'approve'
  | 'publish'
  | 'readPullState'
  | 'planRound'
  | 'readLiveRound'
  | 'concludeRound'
  | 'publishRound'
  | 'mutationTimings'
  | 'mutateShard'
  | 'mergeMutation'
  | 'saveMutationTimings'

/** The operations and the services `make` holds, which the Steps run. */
export interface StepsInput {
  readonly review: Pick<ReviewShape, Operation>
  readonly targets: ReviewTargetShape
  readonly git: GitShape
}

/**
 * The snapshot Step's input: a pull request's head is state outside the
 * checkout, so its snapshot is reused inside one run and never across runs,
 * where the run is the Round's, which every CI job of a Round shares, or this
 * one, which `--continue` resumes.
 */
export interface SnapshotStepInput extends SnapshotInput {
  readonly round: RoundContext | undefined
}

/**
 * Where to read the settings at the base, and the ones a CI caller sets, each
 * of which wins and becomes a line of `warnings.txt`, which the caller turns
 * into an annotation.
 */
export interface SettingsAtInput {
  readonly base: string
  readonly ci: Settings | undefined
}

export interface PlanStepInput {
  readonly snapshot: Snapshot
  readonly settings: Settings
}

/**
 * The Reviewers of a run, the lines in scope, and where they live; every
 * Reviewer settles before the Steps fail, so a failed host interrupts no Step
 * Record.
 */
export interface ReviewersStepInput {
  readonly reviewers: readonly ReviewerState[]
  readonly snapshot: Snapshot
  readonly worktrees: Worktrees
  readonly files: readonly FileRanges[]
}

/**
 * One Reviewer, which runs while Pending as its own Step, keyed by the base
 * worktree's tree and the agent joined with the Profile; a Reviewer with no
 * valid report or one that changed the head worktree fails alone and writes no
 * record, so a later CI job that finds no record of it counts it as not
 * completed.
 */
interface ReviewerStepInput extends Omit<ReviewersStepInput, 'reviewers'> {
  readonly reviewer: ReviewerState
}

/**
 * `post` keeps every finding with no Approval Step; otherwise the Approval
 * Step asks the developer or applies the decision given for it, whose input
 * holds that decision so a new one is a new approval, and the reviewed commit
 * so an answer never carries over to another one.
 */
export interface ApprovalStepInput {
  readonly head: Sha
  readonly draft: ReviewDraft
  readonly post: boolean | undefined
  readonly event: ReviewEvent | undefined
}

export interface PublishStepInput {
  readonly number: number
  readonly head: Sha
  readonly approved: ApprovedReview
}

/** The Reviewers with no report, and why. */
export function incompleteOf(reviewers: readonly ReviewerState[]) {
  return reviewers
    .filter(reviewer => ReviewerState.guards.Incomplete(reviewer))
    .map(({plan, reason}) => ({reviewer: plan.reviewer, reason}))
}

/**
 * Fails a CI job whose own Reviewers gave no report, after their records are
 * written, so a re-run of its failed jobs retries only those Reviewers; an
 * opt-in Reviewer never fails it.
 */
const failInCiJob = Effect.fn('Review.failInCiJob')(function* (
  reviewers: readonly ReviewerState[]
) {
  const steps = yield* Workflow.Steps
  const ran = incompleteOf(reviewers).filter(
    ({reviewer, reason}) => reason !== NO_RECORD && !isOptIn(reviewer)
  )
  if (Option.isSome(steps) && ran.length > 0)
    return yield* new ReviewersIncomplete({reviewers: ran})
  return undefined
})

function reviewSteps(input: StepsInput) {
  const {review, targets, git} = input

  const snapshot = Effect.fn('Review.snapshotStep')(function* (
    stepInput: SnapshotStepInput
  ) {
    const {cwd, target, round} = stepInput
    const workflow = yield* Workflow
    const current = yield* Workflow.CurrentRunId
    const run = round?.run ?? Option.getOrUndefined(current)
    return yield* workflow.step(
      {
        name: 'snapshot',
        input: target._tag === 'PullRequest' ? {...target, run} : target,
        success: Snapshot,
        version: 1,
      },
      targets.snapshot({cwd, target})
    )
  })

  const settings = Effect.fn('Review.settingsAt')(function* (
    stepInput: SettingsAtInput
  ) {
    const workflow = yield* Workflow
    const read = yield* review.settings({cwd: stepInput.base})
    const {settings: merged, warnings} = withCi({
      settings: read,
      ci: stepInput.ci,
    })
    if (warnings.length > 0)
      yield* workflow.artifact({
        name: 'warnings.txt',
        text: `${warnings.join('\n')}\n`,
      })
    return merged
  })

  const gate = Effect.fn('Review.gateStep')(function* (stepInput: GateInput) {
    const workflow = yield* Workflow
    const profile = yield* DomainSpecificAgents.Profile
    const {settings: chosen, snapshot: reviewed} = stepInput
    return yield* workflow
      .step(
        {
          name: 'gate',
          input: {
            head: reviewed.head,
            profile,
            commands: chosen.gate?.commands ?? [],
            checks: chosen['quality-checks'] ?? [],
            wait: chosen['wait-for-checks'] ?? true,
          },
          success: Gate,
          version: 4,
        },
        review.gate(stepInput)
      )
      .pipe(
        Effect.map(stopReason),
        Effect.catchTag(
          ['Review.ChecksNotPassed', 'Review.GateFailed'],
          recordGateStop
        )
      )
  })

  const plan = Effect.fn('Review.planStep')(function* (
    stepInput: PlanStepInput
  ) {
    const {snapshot: reviewed, settings: chosen} = stepInput
    const workflow = yield* Workflow
    return yield* workflow.step(
      {
        name: 'plan',
        input: {head: reviewed.head, base: reviewed.base, settings: chosen},
        success: Plan,
        version: 1,
      },
      review.plan({files: ReviewTarget.filesOf(reviewed), settings: chosen})
    )
  })

  const reviewer = Effect.fn('Review.reviewerStep')(function* (
    stepInput: ReviewerStepInput
  ) {
    const {reviewer: state, snapshot: reviewed, worktrees, files} = stepInput
    const workflow = yield* Workflow
    const agents = yield* DomainSpecificAgents
    if (state._tag !== 'Pending') return state
    const {plan: own} = state
    return yield* Effect.gen(function* () {
      const {key} = yield* agents.join({agent: agentOf(own.reviewer)})
      const baseTree = yield* git.treeHash({cwd: worktrees.base.path})
      const report = yield* workflow.step(
        {
          name: own.reviewer,
          input: {head: reviewed.head, baseTree, files, plan: own, agent: key},
          success: ReviewerReport,
          version: 1,
        },
        review.review({reviewer: own, files, snapshot: reviewed, worktrees})
      )
      return ReviewerState.cases.Reported.make({plan: own, report})
    }).pipe(
      Effect.catchTags({
        'AgentHost.StepIncomplete': ({reason}) =>
          Effect.succeed(
            ReviewerState.cases.Incomplete.make({plan: own, reason})
          ),
        'ReviewTarget.TreeChanged': () =>
          Effect.succeed(
            ReviewerState.cases.Incomplete.make({
              plan: own,
              reason: 'tree-changed',
            })
          ),
      }),
      Workflow.unrecorded(() =>
        ReviewerState.cases.Incomplete.make({plan: own, reason: NO_RECORD})
      ),
      Effect.tap(next =>
        next._tag === 'Incomplete'
          ? Effect.logWarning(`${own.reviewer} gave no report: ${next.reason}`)
          : Effect.void
      )
    )
  })

  const reviewers = Effect.fn('Review.reviewerSteps')(function* (
    stepInput: ReviewersStepInput
  ) {
    const {reviewers: states, ...opened} = stepInput
    return yield* Effect.validate(
      states,
      state => reviewer({reviewer: state, ...opened}),
      {concurrency: 'unbounded'}
    ).pipe(
      Effect.mapError(([first]) => first),
      Effect.tap(failInCiJob)
    )
  })

  const verify = Effect.fn('Review.verifyStep')(function* (
    stepInput: ReviewersStepInput
  ) {
    const {snapshot: reviewed, worktrees, files} = stepInput
    const workflow = yield* Workflow
    const reports = stepInput.reviewers.filter(state =>
      ReviewerState.guards.Reported(state)
    )
    return yield* workflow.step(
      {
        name: 'verify',
        input: {head: reviewed.head, base: reviewed.base, files, reports},
        success: Schema.Array(Verified),
        version: 1,
      },
      review.verifyReports({reports, files, worktrees})
    )
  })

  const conclude = Effect.fn('Review.concludeStep')(function* (
    stepInput: ConcludeInput
  ) {
    const {verified, incomplete, mutation} = stepInput
    const workflow = yield* Workflow
    const concluded = {
      verified,
      incomplete,
      ...(mutation === undefined ? {} : {mutation}),
    }
    return yield* workflow.step(
      {name: 'conclude', input: concluded, success: ReviewDraft, version: 1},
      review.conclude(concluded)
    )
  })

  const approve = Effect.fn('Review.approvalStep')(function* (
    stepInput: ApprovalStepInput
  ) {
    const {head, draft, post, event} = stepInput
    const chosen = event === undefined ? {} : {event}
    if (post === true)
      return yield* Effect.fromResult(applyDecision({draft, ...chosen}))
    const workflow = yield* Workflow
    const approval = yield* Approval
    const decision =
      approval._tag === 'Decided' ? {decision: approval.decision} : {}
    return yield* workflow.step(
      {
        name: 'approval',
        input: {head, draft, ...chosen, ...decision},
        success: ApprovedReview,
        version: 1,
      },
      review.approve({draft, ...chosen, ...decision})
    )
  })

  const publish = Effect.fn('Review.publishStep')(function* (
    stepInput: PublishStepInput
  ) {
    const {number, head, approved} = stepInput
    const workflow = yield* Workflow
    const cwd = yield* Workflow.Directory
    return yield* workflow.step(
      {
        name: 'publish',
        input: {number, head},
        success: Published,
        version: 1,
      },
      review.publish({cwd, number, commit: head, approved})
    )
  })

  return {
    snapshotStep: snapshot,
    settingsAt: settings,
    gateStep: gate,
    planStep: plan,
    reviewerSteps: reviewers,
    verifyStep: verify,
    concludeStep: conclude,
    approvalStep: approve,
    publishStep: publish,
  }
}

/**
 * The Steps of the code-review Workflow: each declares its name, its version,
 * its key input and its result, and runs the operation that gives it.
 */
export function stepsOf(input: StepsInput) {
  return {
    ...reviewSteps(input),
    ...roundSteps(input),
    ...mutationSteps(input),
  }
}

export type ReviewSteps = ReturnType<typeof stepsOf>
