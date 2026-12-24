import type {
  Applied,
  CommentCount,
  Judged,
  Verified,
} from '../modules/comment-sicko/main.ts'
import type {
  Approver,
  Published,
  ReviewDraft,
  RoundPublished,
  StopReason,
} from '../modules/review/main.ts'
import type {
  Codec,
  RunnerConfig,
  RunResult,
  WorkflowDefinition,
} from '../modules/workflow/main.ts'

import {Console, Effect, Option, Schema} from 'effect'
import {Argument, CliError, Command, Flag} from 'effect/cli'

import {Decision, Review, ReviewEvent} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

function invalid(message: string) {
  return Effect.fail(new CliError.ValidationError({message}))
}

interface PrintInput {
  readonly run: RunResult<unknown>
  readonly summary: string
}

const print = Effect.fn('WorkflowCommand.print')(function* (input: PrintInput) {
  const {run, summary} = input
  yield* Console.log(summary)
  yield* Console.log(`Run folder: ${run.folder}`)
})

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

const DELIVERIES = ['apply', 'return'] as const

/** The comment-cleanup result fields the summary reads. */
interface CleanupSummaryInput {
  readonly before: CommentCount
  readonly judged: Judged
  readonly applied: Applied
  readonly verified: Verified
  readonly deliver: (typeof DELIVERIES)[number]
  readonly written: readonly string[]
}

function cleanupSummary(name: string, input: CleanupSummaryInput) {
  const {before, judged, applied, verified, deliver, written} = input
  const counted = `${before.total} -> ${verified.after.total} comment lines in ${plural(before.files.length, 'file')}`
  const delivered =
    deliver === 'apply'
      ? `applied to ${plural(written.length, 'file')}`
      : 'the patch is in patch.diff'
  const byHand =
    verified.byHand.length === 0
      ? ''
      : ` Check these type-only files by hand: ${verified.byHand.join(', ')}.`
  return `${name} deleted ${plural(applied.deletions.length, 'comment')} (${counted}), skipped ${applied.skips.length} and flagged ${plural(judged.flags.length, 'symbol')}; ${delivered}.${byHand}`
}

interface TargetFlags {
  readonly paths: readonly string[]
  readonly base: Option.Option<string>
}

/** A sweep of the paths when any is given, otherwise the working tree. */
function targetOf(flags: TargetFlags) {
  const {paths, base} = flags
  if (paths.length > 0) return {_tag: 'Paths', paths}
  return Option.match(base, {
    onNone: () => ({_tag: 'WorkingTree'}),
    onSome: branch => ({_tag: 'WorkingTree', base: branch}),
  })
}

/** The comment-cleanup Workflow, whose result the summary reads. */
type CommentCleanupDefinition<I extends Codec, E, R> = WorkflowDefinition<
  I,
  Schema.Codec<CleanupSummaryInput, unknown>,
  E,
  R
>

function commentCleanup<I extends Codec, E, R>(
  definition: CommentCleanupDefinition<I, E, R>
) {
  return Command.make(
    definition.name,
    {
      ...Workflow.runnerFlags(definition.input),
      paths: Flag.String('paths').pipe(
        Flag.withDescription(
          'The files or folders to sweep, instead of the working tree'
        ),
        Flag.atLeast(0)
      ),
      morePaths: Argument.String('path').pipe(Argument.variadic()),
      base: Flag.String('base').pipe(
        Flag.withDescription(
          "The branch the working tree is diffed against, origin's default branch when left out"
        ),
        Flag.optional
      ),
      deliver: Flag.Literals('deliver', DELIVERIES).pipe(
        Flag.withDescription(
          'apply puts the patch on the working tree, return only writes patch.diff'
        ),
        Flag.optional
      ),
    },
    config =>
      Effect.gen(function* () {
        const paths = [...config.paths, ...config.morePaths]
        const workflows = yield* Workflow
        const started = yield* workflows.start({
          definition,
          runner: config,
          fromFlags: {
            target: targetOf({paths, base: config.base}),
            deliver: Option.getOrElse(config.deliver, () => 'apply'),
          },
        })
        if (Option.isNone(started)) return undefined
        const run = started.value
        return yield* print({
          run,
          summary: cleanupSummary(definition.name, run.result),
        })
      })
  ).pipe(
    Command.withDescription(definition.summary),
    Command.validate(config => {
      const hasPaths = config.paths.length + config.morePaths.length > 0
      const hasBase = Option.isSome(config.base)
      const hasDeliver = Option.isSome(config.deliver)
      if (hasPaths && hasBase)
        return invalid(
          '--base is the base of the working tree, so it takes no --paths.'
        )
      return Workflow.checkRunner({
        runner: config,
        workflowFlags: [
          ...(hasPaths ? ['--paths'] : []),
          ...(hasBase ? ['--base'] : []),
          ...(hasDeliver ? ['--deliver'] : []),
        ],
      })
    })
  )
}

/** A code-review run that stopped awaiting approval, with its draft. */
interface AwaitingApproval {
  readonly _tag: 'AwaitingApproval'
  readonly draft: ReviewDraft
  readonly review: string
}

/** A code-review run that posted its Review. */
interface PublishedReview {
  readonly _tag: 'Published'
  readonly published: Published
  readonly review: string
}

/** A code-review run that stopped before any Reviewer. */
interface Stopped {
  readonly _tag: 'Stopped'
  readonly reason: StopReason
}

/** A code-review run that ran a Round as the bot. */
interface Round {
  readonly _tag: 'Round'
  readonly published: RoundPublished
}

type CodeReviewResult = AwaitingApproval | PublishedReview | Round | Stopped

/** The code-review Workflow, whose result the summary reads. */
type CodeReviewDefinition<I extends Codec, E, R> = WorkflowDefinition<
  I,
  Schema.Codec<CodeReviewResult, unknown>,
  E,
  R
>

interface ReviewFlags {
  readonly pr: Option.Option<number>
  readonly base: Option.Option<string>
  readonly post: boolean
  readonly event: Option.Option<ReviewEvent>
}

/** The input the code-review flags give. */
function reviewInputOf(flags: ReviewFlags) {
  const {pr, base, post, event} = flags
  return {
    target: Option.match(pr, {
      onNone: () => targetOf({paths: [], base}),
      onSome: number => ({_tag: 'PullRequest', number}),
    }),
    ...(post ? {post} : {}),
    ...Option.match(event, {
      onNone: () => ({}),
      onSome: chosen => ({event: chosen}),
    }),
  }
}

/**
 * A first run awaits approval, `--continue` asks in the terminal, and
 * `--continue` with `--approval` applies the decision it gives.
 */
function approverOf(
  runner: RunnerConfig<unknown>,
  approval: Option.Option<Decision>
): Approver {
  if (Option.isNone(runner.continue)) return {_tag: 'Await'}
  return Option.match(approval, {
    onNone: () => ({_tag: 'Prompt'}),
    onSome: decision => ({_tag: 'Decided', decision}),
  })
}

interface StoppedInput {
  readonly name: string
  readonly run: RunResult<unknown>
  readonly reason: StopReason
}

const stopped = Effect.fn('WorkflowCommand.stopped')(function* (
  input: StoppedInput
) {
  const {name, run, reason} = input
  const summary = Review.stopSummary({name, reason})
  yield* print({run, summary})
  if (reason._tag === 'GateFailed') yield* Console.error(reason.output)
  return yield* new CliError.UserError({cause: reason, userMessage: summary})
})

function codeReview<I extends Codec, E, R>(
  definition: CodeReviewDefinition<I, E, R>
) {
  return Command.make(
    definition.name,
    {
      ...Workflow.runnerFlags(definition.input),
      base: Flag.String('base').pipe(
        Flag.withDescription(
          "The branch the working tree is diffed against, origin's default branch when left out"
        ),
        Flag.optional
      ),
      pr: Flag.Int('pr').pipe(
        Flag.withDescription(
          'The pull request on origin to review, instead of the working tree'
        ),
        Flag.optional
      ),
      post: Flag.Boolean('post').pipe(
        Flag.withDescription(
          'Posts the Review to the pull request as you, with no approval'
        ),
        Flag.withDefault(false)
      ),
      event: Flag.Literals('event', ReviewEvent.literals).pipe(
        Flag.withDescription(
          'The event to post, instead of APPROVE with no blocker and REQUEST_CHANGES with one'
        ),
        Flag.optional
      ),
      approval: Flag.String('approval').pipe(
        Flag.withSchema(Schema.fromJsonString(Decision)),
        Flag.withDescription(
          'The decision on the draft of the run --continue resumes, as JSON: {keep, edits?, event?}'
        ),
        Flag.optional
      ),
    },
    config =>
      Effect.gen(function* () {
        const {name} = definition
        const workflows = yield* Workflow
        const started = workflows.start({
          definition,
          runner: config,
          fromFlags: reviewInputOf(config),
        })
        const ended = yield* started.pipe(
          Effect.provideService(
            Review.Approval,
            approverOf(config, config.approval)
          )
        )
        if (Option.isNone(ended)) return undefined
        const run = ended.value
        const {result} = run
        if (result._tag === 'Stopped')
          return yield* stopped({name, run, reason: result.reason})
        if (result._tag === 'Round') {
          const {summary, problems} = Review.roundSummary({
            name,
            published: result.published,
          })
          yield* print({run, summary})
          if (problems.length === 0) return undefined
          yield* Effect.forEach(problems, Console.error, {concurrency: 1})
          return yield* new CliError.UserError({
            cause: result.published,
            userMessage: summary,
          })
        }
        if (result._tag === 'Published')
          return yield* print({
            run,
            summary: Review.publishedSummary({
              name,
              published: result.published,
            }),
          })
        yield* Console.log(Review.draftSummary({name, draft: result.draft}))
        yield* Console.log(`Draft: ${result.review}`)
        if (Option.isSome(config.pr))
          yield* Console.log(
            `Approve and post: operator workflow ${name} --continue ${run.runId}`
          )
        return yield* Console.log(`Run folder: ${run.folder}`)
      })
  ).pipe(
    Command.withDescription(definition.summary),
    Command.validate(config => {
      const hasPr = Option.isSome(config.pr)
      const hasBase = Option.isSome(config.base)
      if (hasPr && hasBase)
        return invalid(
          "--pr reviews against the pull request's own base, so it takes no --base."
        )
      if (config.post && !hasPr)
        return invalid('--post posts to a pull request, so it needs --pr.')
      if (Option.isSome(config.approval) && Option.isNone(config.continue))
        return invalid(
          '--approval answers the approval of the run --continue resumes, so it needs --continue.'
        )
      return Workflow.checkRunner({
        runner: config,
        workflowFlags: [
          ...(hasPr ? ['--pr'] : []),
          ...(hasBase ? ['--base'] : []),
          ...(config.post ? ['--post'] : []),
          ...(Option.isSome(config.event) ? ['--event'] : []),
        ],
      })
    })
  )
}

/**
 * The Workflows `operator workflow` runs, with rule-changes and adr-review
 * already built.
 */
interface Workflows<
  I extends Codec,
  E,
  R,
  ReviewInput extends Codec,
  ReviewError,
  ReviewRequirements,
  RuleChanges extends Command.Command.Any,
  AdrReview extends Command.Command.Any,
> {
  readonly commentCleanup: CommentCleanupDefinition<I, E, R>
  readonly codeReview: CodeReviewDefinition<
    ReviewInput,
    ReviewError,
    ReviewRequirements
  >
  readonly ruleChanges: RuleChanges
  readonly adrReview: AdrReview
}

/** `operator workflow <name>`: one hand-written subcommand per Workflow. */
export function workflow<
  I extends Codec,
  E,
  R,
  ReviewInput extends Codec,
  ReviewError,
  ReviewRequirements,
  RuleChanges extends Command.Command.Any,
  AdrReview extends Command.Command.Any,
>(
  workflows: Workflows<
    I,
    E,
    R,
    ReviewInput,
    ReviewError,
    ReviewRequirements,
    RuleChanges,
    AdrReview
  >
) {
  return Command.make('workflow').pipe(
    Command.withDescription('Run a Workflow'),
    Command.withSubcommands([
      workflows.adrReview,
      codeReview(workflows.codeReview),
      commentCleanup(workflows.commentCleanup),
      workflows.ruleChanges,
    ])
  )
}
