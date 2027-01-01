import type {Plan} from '../modules/review/main.ts'
import type {WorkflowDefinition} from '../modules/workflow/main.ts'

import {Effect, Match, Option, Schema} from 'effect'

import {FileRanges, Git, Sha} from '../modules/git/main.ts'
import {
  ReviewTarget,
  Snapshot,
  Target,
  Worktrees,
} from '../modules/review-target/main.ts'
import {
  ApprovedReview,
  CiSettings,
  IncompleteReviewer,
  Mutation,
  MutationRun,
  Published,
  Review,
  ReviewDraft,
  ReviewerState,
  ReviewEvent,
  RoundContext,
  RoundOutcome,
  RoundPlan,
  RoundPublished,
  Settings,
  StopReason,
  Verified,
} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/**
 * Why an input cannot run: `--post` needs a pull request, and a Round runs
 * only on a pull request, as the bot, with no approval of a developer's.
 */
interface InputFields {
  readonly target: Target
  readonly post?: boolean
  readonly event?: ReviewEvent
  readonly round?: RoundContext
}

function invalidInput(input: InputFields) {
  const {target, post, event, round} = input
  if (post === true && target._tag !== 'PullRequest')
    return '--post posts to a pull request, so it needs --pr.'
  if (round === undefined) return undefined
  if (target._tag !== 'PullRequest') return 'A Round runs on a pull request.'
  if (post !== undefined || event !== undefined)
    return 'A Round posts as the bot, so it takes no --post or --event.'
  return undefined
}

/**
 * The Review Target, whether to post with no approval, and the event to post
 * when it is not the default; a CI caller adds the Round it runs as the bot
 * and the settings it sets as inputs, which win over the file.
 */
const Input = Schema.Struct({
  target: Schema.Union([Target.cases.WorkingTree, Target.cases.PullRequest]),
  post: Schema.optionalKey(Schema.Boolean),
  event: Schema.optionalKey(ReviewEvent),
  round: Schema.optionalKey(RoundContext),
  ci: Schema.optionalKey(CiSettings),
}).check(Schema.makeFilter(input => invalidInput(input) ?? true))
type Input = typeof Input.Type

const Result = Schema.TaggedUnion({
  AwaitingApproval: {draft: ReviewDraft, review: Schema.String},
  Published: {published: Published, review: Schema.String},
  Round: {published: RoundPublished},
  Stopped: {reason: StopReason},
})

const Opened = {snapshot: Snapshot, worktrees: Worktrees}

const Mutating = {mutation: Schema.optionalKey(MutationRun)}

/** The pull request a run posts to, and the commit it reviewed. */
const Posting = {number: Schema.Int, head: Sha}

/** The Round a run on a pull request runs as the bot, once it is planned. */
const Rounded = {round: Schema.optionalKey(RoundPlan)}

const State = Schema.TaggedUnion({
  Gating: {},
  Planning: {...Opened, settings: Settings},
  Reviewing: {
    ...Opened,
    ...Mutating,
    ...Rounded,
    files: Schema.Array(FileRanges),
    reviewers: Schema.Array(ReviewerState),
  },
  Verifying: {
    ...Opened,
    ...Mutating,
    ...Rounded,
    files: Schema.Array(FileRanges),
    reviewers: Schema.Array(ReviewerState),
  },
  Concluding: {
    ...Rounded,
    head: Sha,
    verified: Schema.Array(Verified),
    incomplete: Schema.Array(IncompleteReviewer),
    mutation: Schema.optionalKey(Mutation),
  },
  PublishingRound: {...Posting, outcome: RoundOutcome},
  RoundDone: {published: RoundPublished},
  AwaitingApproval: {draft: ReviewDraft, review: Schema.String},
  Approving: {...Posting, draft: ReviewDraft, review: Schema.String},
  Publishing: {...Posting, approved: ApprovedReview, review: Schema.String},
  Done: {published: Published, review: Schema.String},
  Stopped: {reason: StopReason},
})
type State = typeof State.Type

interface NextInput {
  readonly state: State
  readonly input: Input
}

interface ReviewingInput {
  readonly snapshot: Snapshot
  readonly worktrees: Worktrees
  readonly plan: Plan
  readonly mutation: MutationRun | undefined
}

function reviewing(reviewingInput: ReviewingInput): State {
  const {snapshot, worktrees, plan, mutation} = reviewingInput
  return State.cases.Reviewing.make({
    snapshot,
    worktrees,
    ...(mutation === undefined ? {} : {mutation}),
    ...(plan.round === undefined ? {} : {round: plan.round}),
    files: plan.files,
    reviewers: plan.reviewers.map(reviewer =>
      ReviewerState.cases.Pending.make({plan: reviewer})
    ),
  })
}

function stopped(reason: StopReason): State {
  return State.cases.Stopped.make({reason})
}

/**
 * Steps the run once, where each `Step` call on `review` is one Step, or the
 * Steps of one kind; leaving Gating opens the worktrees in the run's Scope, so
 * a replayed Snapshot opens them again.
 */
const next = Effect.fn('CodeReview.next')(function* (machine: NextInput) {
  const {state, input} = machine
  const workflow = yield* Workflow
  const targets = yield* ReviewTarget
  const review = yield* Review
  const git = yield* Git
  const cwd = yield* Workflow.Directory

  return yield* Match.valueTags(state, {
    Gating: () =>
      Effect.gen(function* () {
        const {target, round, ci} = input
        const snapshot = yield* review.snapshotStep({cwd, target, round})
        if (snapshot._tag === 'WorkingTree') {
          const {base, head, baseBranch} = snapshot
          const changed = yield* git.diffNames({cwd, from: base, to: head})
          if (changed.length === 0)
            return stopped(StopReason.cases.NoChanges.make({base: baseBranch}))
        }
        const worktrees = yield* targets.worktrees({cwd, snapshot})
        const base = worktrees.base.path
        const settings = yield* review.settingsAt({base, ci})
        const headWorktree = worktrees.head.path
        const gate = yield* review.gateStep({
          cwd,
          settings,
          snapshot,
          headWorktree,
        })
        const reason = Review.stopReason(gate)
        return reason === undefined
          ? State.cases.Planning.make({snapshot, worktrees, settings})
          : stopped(reason)
      }).pipe(
        Effect.catchTag(
          ['Review.ChecksNotPassed', 'Review.GateFailed'],
          error =>
            Effect.gen(function* () {
              const reason = Review.gateStop(error)
              if (
                reason._tag !== 'GateFailed' ||
                error._tag !== 'Review.GateFailed' ||
                error.log === undefined
              )
                return stopped(reason)
              const diagnostics = yield* workflow
                .artifact({
                  name: 'gate-failure.log',
                  text: error.log,
                  private: true,
                })
                .pipe(
                  Effect.asSome,
                  Effect.catchDefect(() => Effect.succeedNone)
                )
              return stopped(
                Option.isSome(diagnostics)
                  ? {...reason, diagnostics: diagnostics.value}
                  : reason
              )
            })
        )
      ),
    Planning: ({snapshot, worktrees, settings}) =>
      Effect.gen(function* () {
        const {round} = input
        const {base} = snapshot
        if (round === undefined || snapshot._tag !== 'PullRequest') {
          const plan = yield* review.planStep({snapshot, settings})
          const mutation = yield* review.mutationTimingsStep({
            snapshot,
            settings,
            since: base,
          })
          return reviewing({snapshot, worktrees, plan, mutation})
        }
        const {number} = snapshot
        const pull = yield* review.pullStateStep({number, round})
        const stop = Review.roundStop(pull)
        if (stop !== undefined) return stopped(stop)
        const plan = yield* review.planRoundStep({
          snapshot,
          settings,
          state: pull,
        })
        const since = plan.round?.mutationSince ?? base
        const mutation = yield* review.mutationTimingsStep({
          snapshot,
          settings,
          since,
        })
        return reviewing({snapshot, worktrees, plan, mutation})
      }),
    Reviewing: ({_tag, ...opened}) =>
      review
        .reviewerSteps(opened)
        .pipe(
          Effect.map(reviewers =>
            State.cases.Verifying.make({...opened, reviewers})
          )
        ),
    Verifying: ({round, mutation: run, ...opened}) => {
      const {head} = opened.snapshot
      const mutating =
        run === undefined
          ? Effect.succeed({})
          : Review.reviewedCode({
              cwd,
              snapshot: opened.snapshot,
              headWorktree: opened.worktrees.head.path,
            }).pipe(
              Effect.flatMap(root =>
                review.mutationShardSteps({head, run, root})
              ),
              Effect.flatMap(shards => review.mutationStep({run, shards})),
              Effect.map(mutation => ({mutation}))
            )
      return Effect.all([review.verifyStep(opened), mutating], {
        concurrency: 'unbounded',
      }).pipe(
        Effect.map(([verified, mutated]) =>
          State.cases.Concluding.make({
            ...(round === undefined ? {} : {round}),
            head,
            verified,
            incomplete: Review.incompleteOf(opened.reviewers),
            ...mutated,
          })
        )
      )
    },
    Concluding: ({_tag, round, head, ...concluded}) =>
      Effect.gen(function* () {
        const {target, round: context} = input
        if (round !== undefined) {
          if (context === undefined || target._tag !== 'PullRequest')
            return yield* Effect.die(
              new Error('A Round runs on a pull request.')
            )
          const {number} = target
          const outcome = yield* review.concludeRoundStep({
            ...concluded,
            number,
            round,
            head,
            context,
          })
          if (outcome === undefined)
            return stopped(
              StopReason.cases.RoundLimit.make({round: round.round - 1})
            )
          if (outcome._tag !== 'AlreadyPosted')
            yield* workflow.artifact({
              name: 'review.md',
              text: `${outcome._tag === 'Review' ? outcome.review.body : outcome.body}\n`,
            })
          return State.cases.PublishingRound.make({number, head, outcome})
        }
        const draft = yield* review.concludeStep(concluded)
        const path = yield* workflow.artifact({
          name: 'review.md',
          text: Review.draftMarkdown(draft),
        })
        const approval = yield* Review.Approval
        if (
          target._tag === 'PullRequest' &&
          (input.post === true || approval._tag !== 'Await')
        )
          return State.cases.Approving.make({
            number: target.number,
            head,
            draft,
            review: path,
          })
        return State.cases.AwaitingApproval.make({draft, review: path})
      }),
    Approving: ({number, head, draft, review: path}) =>
      review
        .approvalStep({head, draft, post: input.post, event: input.event})
        .pipe(
          Effect.map(approved =>
            State.cases.Publishing.make({number, head, approved, review: path})
          )
        ),
    Publishing: ({number, head, approved, review: path}) =>
      review
        .publishStep({number, head, approved})
        .pipe(
          Effect.map(published =>
            State.cases.Done.make({published, review: path})
          )
        ),
    PublishingRound: ({number, head, outcome}) =>
      Effect.gen(function* () {
        const {round: context} = input
        if (context === undefined)
          return yield* Effect.die(new Error('A Round runs as the bot.'))
        const published = yield* review.publishRoundStep({
          number,
          head,
          outcome,
          context,
        })
        return State.cases.RoundDone.make({published})
      }),
    AwaitingApproval: current => Effect.succeed(current),
    Done: current => Effect.succeed(current),
    RoundDone: current => Effect.succeed(current),
    Stopped: current => Effect.succeed(current),
  })
})

/** The states no Step leaves, which end the run. */
const isFinal = State.isAnyOf([
  'AwaitingApproval',
  'Done',
  'RoundDone',
  'Stopped',
])

const run = Effect.fn('CodeReview.run')(function* (input: Input) {
  let state: State = State.cases.Gating.make({})
  while (!isFinal(state)) state = yield* next({state, input})
  return Match.valueTags(state, {
    AwaitingApproval: ({draft, review}) =>
      Result.cases.AwaitingApproval.make({draft, review}),
    Done: ({published, review}) =>
      Result.cases.Published.make({published, review}),
    RoundDone: ({published}) => Result.cases.Round.make({published}),
    Stopped: ({reason}) => Result.cases.Stopped.make({reason}),
  })
}, Effect.scoped)

export const CodeReview = {
  name: 'code-review',
  summary:
    'Review the working tree or a pull request with the five Reviewers, write the draft Review, and post it once approved',
  input: Input,
  result: Result,
  run,
} satisfies WorkflowDefinition<typeof Input, typeof Result>
