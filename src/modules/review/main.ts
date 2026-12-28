import type {HostFailed, StepIncomplete} from '../agent-host/main.ts'
import type {
  AgentFileInvalid,
  AgentNotFound,
} from '../domain-specific-agents/main.ts'
import type {GitFailed} from '../git/main.ts'
import type {GitHubError} from '../github/main.ts'
import type {TreeChanged} from '../review-target/main.ts'
import type {ApproveInput} from './approve.ts'
import type {ConcludeRoundInput} from './conclude-round.ts'
import type {ConcludeInput} from './conclude.ts'
import type {
  ApprovalQuit,
  ChecksNotPassed,
  GateFailed,
  HeadMoved,
  InvalidDecision,
  InvalidSettings,
  InvalidTransition,
  MutationIncomplete,
} from './errors.ts'
import type {GateInput} from './gate.ts'
import type {
  CompletedShard,
  MergeMutationInput,
  MutateInput,
  MutationTimingsInput,
  SaveMutationTimingsInput,
} from './mutation.ts'
import type {PlanInput} from './plan.ts'
import type {PublishRoundInput} from './publish-round.ts'
import type {PublishInput} from './publish.ts'
import type {ReadPullStateInput} from './pull-state.ts'
import type {ReviewerInput} from './reviewer.ts'
import type {PlanRoundInput} from './round.ts'
import type {
  ApprovedReview,
  Gate,
  LiveRound,
  Mutation,
  MutationShard,
  MutationTimings,
  Plan,
  Published,
  PullState,
  ReviewDraft,
  ReviewerReport,
  RoundOutcome,
  RoundPublished,
  Settings,
  Verified,
} from './schemas.ts'
import type {SettingsInput} from './settings.ts'
import type {ReviewSteps} from './steps.ts'
import type {VerifyInput, VerifyReportsInput} from './verify.ts'
import type {Effect} from 'effect'
import type {Prompt} from 'effect/cli'

import {Context, Layer} from 'effect'

import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {APPROVAL_AUTHORS} from './approval.ts'
import {applyDecision} from './approve.ts'
import {draftMarkdown} from './conclude.ts'
import {withFingerprints} from './fingerprints.ts'
import {gateStop, reviewedCode, stopReason} from './gate.ts'
import {holdRound, LAST_ATTEMPT, NO_RECORD} from './hold.ts'
import {
  decide,
  NEEDS_HUMAN,
  ROUND_LIMIT,
  RoundEffect,
  RoundEvent,
  roundStateOf,
  threadKey,
} from './machine.ts'
import {make} from './make.ts'
import {
  answerMarker,
  findingMarker,
  readAnswer,
  readFindingMarker,
  readRefusalMarker,
  readRoundMarker,
  refusalMarker,
  REPLY_MARKER,
  roundMarker,
} from './markers.ts'
import {mutationRun} from './mutation.ts'
import {agentOf, AGENTS, isOptIn, ROSTER} from './roster.ts'
import {roundStop} from './round-stop.ts'
import {Approval, decodeSettings, GateTimeout, withCi} from './settings.ts'
import {incompleteOf} from './steps.ts'
import {
  draftSummary,
  publishedSummary,
  roundSummary,
  stopSummary,
} from './summary.ts'

/**
 * One line per operation a Step of the code-review Workflow runs, then one per
 * Step in the Workflow's order, which runs only inside a run of the `Workflow`.
 */
export interface ReviewShape {
  readonly settings: (
    input: SettingsInput
  ) => Effect.Effect<Settings, InvalidSettings>
  readonly gate: (
    input: GateInput
  ) => Effect.Effect<Gate, ChecksNotPassed | GateFailed | GitHubError>
  readonly plan: (input: PlanInput) => Effect.Effect<Plan>
  readonly review: (
    input: ReviewerInput
  ) => Effect.Effect<
    ReviewerReport,
    | StepIncomplete
    | HostFailed
    | AgentNotFound
    | AgentFileInvalid
    | GitFailed
    | TreeChanged
  >
  readonly verify: (input: VerifyInput) => Effect.Effect<Verified, GitFailed>
  readonly verifyReports: (
    input: VerifyReportsInput
  ) => Effect.Effect<Verified[], GitFailed>
  readonly mutationTimings: (
    input: MutationTimingsInput
  ) => Effect.Effect<MutationTimings>
  readonly mutate: (
    input: MutateInput
  ) => Effect.Effect<CompletedShard, MutationIncomplete>
  readonly mutateShard: (
    input: MutateInput
  ) => Effect.Effect<MutationShard, MutationIncomplete>
  readonly mergeMutation: (input: MergeMutationInput) => Effect.Effect<Mutation>
  readonly saveMutationTimings: (
    input: SaveMutationTimingsInput
  ) => Effect.Effect<void>
  readonly conclude: (input: ConcludeInput) => Effect.Effect<ReviewDraft>
  readonly approve: (
    input: ApproveInput
  ) => Effect.Effect<
    ApprovedReview,
    InvalidDecision | ApprovalQuit,
    Prompt.Environment
  >
  readonly publish: (
    input: PublishInput
  ) => Effect.Effect<Published, GitHubError | HeadMoved>
  readonly readPullState: (
    input: ReadPullStateInput
  ) => Effect.Effect<PullState, GitHubError>
  readonly planRound: (input: PlanRoundInput) => Effect.Effect<Plan, GitFailed>
  readonly readLiveRound: (
    input: ReadPullStateInput
  ) => Effect.Effect<LiveRound, GitHubError>
  readonly concludeRound: (
    input: ConcludeRoundInput
  ) => Effect.Effect<RoundOutcome, InvalidTransition>
  readonly publishRound: (
    input: PublishRoundInput
  ) => Effect.Effect<RoundPublished, GitHubError>
  readonly snapshotStep: ReviewSteps['snapshotStep']
  readonly settingsAt: ReviewSteps['settingsAt']
  readonly gateStep: ReviewSteps['gateStep']
  readonly planStep: ReviewSteps['planStep']
  readonly pullStateStep: ReviewSteps['pullStateStep']
  readonly planRoundStep: ReviewSteps['planRoundStep']
  readonly mutationTimingsStep: ReviewSteps['mutationTimingsStep']
  readonly reviewerSteps: ReviewSteps['reviewerSteps']
  readonly verifyStep: ReviewSteps['verifyStep']
  readonly mutationShardSteps: ReviewSteps['mutationShardSteps']
  readonly mutationStep: ReviewSteps['mutationStep']
  readonly concludeStep: ReviewSteps['concludeStep']
  readonly concludeRoundStep: ReviewSteps['concludeRoundStep']
  readonly approvalStep: ReviewSteps['approvalStep']
  readonly publishStep: ReviewSteps['publishStep']
  readonly publishRoundStep: ReviewSteps['publishRoundStep']
}

/**
 * The code-review Workflow's Reviewers, Comment Sicko among them when a project
 * opts in, their Steps and the Review they conclude, and the markers that hold
 * Round state on a pull request, whose pure printers and readers are statics so
 * code outside a Workflow calls them directly.
 */
export class Review extends Context.Service<Review, ReviewShape>()(
  'operator/modules/review/Review'
) {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([
      AgentHost.layer,
      ReviewTarget.layer,
      Git.layer,
      GitHub.layer,
      MutationTesting.layer,
      CommentSicko.layer,
    ])
  )
  static readonly roster = ROSTER
  static readonly approvalAuthors = APPROVAL_AUTHORS
  static readonly agents = AGENTS
  static readonly agentOf = agentOf
  static readonly isOptIn = isOptIn
  static readonly incompleteOf = incompleteOf
  static readonly roundMarker = roundMarker
  static readonly readRoundMarker = readRoundMarker
  static readonly findingMarker = findingMarker
  static readonly readFindingMarker = readFindingMarker
  static readonly refusalMarker = refusalMarker
  static readonly readRefusalMarker = readRefusalMarker
  static readonly answerMarker = answerMarker
  static readonly readAnswer = readAnswer
  static readonly REPLY_MARKER = REPLY_MARKER
  static readonly withFingerprints = withFingerprints
  static readonly decodeSettings = decodeSettings
  static readonly withCi = withCi
  static readonly draftMarkdown = draftMarkdown
  static readonly mutationRun = mutationRun
  static readonly applyDecision = applyDecision
  static readonly stopReason = stopReason
  static readonly gateStop = gateStop
  static readonly reviewedCode = reviewedCode
  static readonly roundStop = roundStop
  static readonly Approval = Approval
  static readonly GateTimeout = GateTimeout
  static readonly draftSummary = draftSummary
  static readonly stopSummary = stopSummary
  static readonly publishedSummary = publishedSummary
  static readonly roundSummary = roundSummary
  static readonly roundStateOf = roundStateOf
  static readonly decide = decide
  static readonly RoundEvent = RoundEvent
  static readonly RoundEffect = RoundEffect
  static readonly threadKey = threadKey
  static readonly NEEDS_HUMAN = NEEDS_HUMAN
  static readonly ROUND_LIMIT = ROUND_LIMIT
  static readonly holdRound = holdRound
  static readonly NO_RECORD = NO_RECORD
  static readonly lastAttempt = LAST_ATTEMPT
}

export type {ApplyInput, ApproveInput} from './approve.ts'
export type {ConcludeInput} from './conclude.ts'
export type {ConcludeRoundInput} from './conclude-round.ts'
export type {PublishRoundInput} from './publish-round.ts'
export {
  ApprovalQuit,
  ChecksNotPassed,
  GateFailed,
  HeadMoved,
  InvalidDecision,
  InvalidSettings,
  InvalidTransition,
  MutationIncomplete,
  ReviewersIncomplete,
  RoundHeld,
} from './errors.ts'
export type {HoldRoundInput} from './hold.ts'
export type {
  DecideInput,
  RoundEffect,
  RoundEvent,
  RoundDecision,
  RoundFacts,
  StateInput,
  ThreadKeyInput,
} from './machine.ts'
export type {AnchoredFinding, Fingerprinted} from './fingerprints.ts'
export type {GateInput, ReviewedCodeInput} from './gate.ts'
export type {PlanInput} from './plan.ts'
export type {PublishInput} from './publish.ts'
export type {ReadPullStateInput} from './pull-state.ts'
export type {PlanRoundInput} from './round.ts'
export type {ReviewerInput} from './reviewer.ts'
export type {AnswerMarkerInput, RefusalMarkerInput} from './markers.ts'
export type {
  CompletedShard,
  MergeMutationInput,
  MutateInput,
  MutationRunInput,
  MutationTimingsInput,
  SaveMutationTimingsInput,
} from './mutation.ts'
export type {RosterEntry} from './roster.ts'
export type {Finding, Report} from './schemas.ts'
export {
  AdrCheck,
  AdrVerdict,
  ApprovedReview,
  Approver,
  Answer,
  AnswerKind,
  AdrMapping,
  CATEGORIES,
  CheckedRule,
  ChecksNotPassedVerdict,
  CiSettings,
  Decision,
  Edit,
  Escalation,
  FindingId,
  Guidance,
  FindingMarker,
  Findings,
  Gate,
  IncompleteReviewer,
  MarkerRule,
  Mutation,
  MutationRun,
  MutationShard,
  MutationStatus,
  MutationTimings,
  NICE_TO_HAVE_ONLY,
  OptInReviewer,
  Plan,
  Published,
  RefusalMarker,
  ReviewComment,
  ReviewDraft,
  ReviewEvent,
  ReviewerId,
  ReviewerPlan,
  ReviewerReport,
  ReviewerState,
  Reports,
  ReviewerStatus,
  RosterId,
  RoundMarker,
  Settings,
  SkillId,
  SourceKind,
  StopReason,
  Tier,
  Verified,
  VerifiedFinding,
  EarlierRound,
  Escalated,
  LiveRound,
  RoundContext,
  Hold,
  PullState,
  RoundOutcome,
  RoundPlan,
  RoundPublished,
  RoundReview,
  RoundState,
  RoundThread,
  RoundVerdict,
  RoundWork,
  ThreadReply,
  ThreadVerdict,
  Trigger,
} from './schemas.ts'
export type {SettingsInput, WithCiInput} from './settings.ts'
export type {
  DraftSummaryInput,
  PublishedSummaryInput,
  RoundSummaryInput,
  StopSummaryInput,
} from './summary.ts'
export type {Reported, VerifyInput, VerifyReportsInput} from './verify.ts'
