import type {
  StepRecordMissing,
  WorkflowDefinition,
} from '../modules/workflow/main.ts'

import {Effect, Match, Option, Schema} from 'effect'

import {
  Adr,
  AdrChanges,
  AdrEntry,
  CriticReport,
  Outcome,
  Published,
  PublishNeedsCi,
} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Sha} from '../modules/git/main.ts'
import {Target} from '../modules/review-target/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/**
 * The pull request a CI run posts its summary comment to, the head commit the
 * comment names, the run it links when the review did not complete, and the
 * login that posts it when that is not a workflow's `github-actions[bot]`.
 */
const Publish = Schema.Struct({
  number: Schema.Int.check(Schema.isGreaterThan(0)),
  head: Sha,
  runUrl: Schema.optionalKey(Schema.String),
  bot: Schema.optionalKey(Schema.String),
})
type Publish = typeof Publish.Type

/**
 * The Review Target, the reason a caller skips the review, such as a fork that
 * gets no model key, and in CI only, the pull request to publish to.
 */
const Input = Schema.Struct({
  target: Schema.Union([Target.cases.WorkingTree, Target.cases.PullRequest]),
  skip: Schema.optionalKey(Schema.String),
  publish: Schema.optionalKey(Publish),
})
type Input = typeof Input.Type

const Result = Schema.Struct({
  outcome: Outcome,
  report: Schema.String,
  published: Schema.optionalKey(Published),
})

const State = Schema.TaggedUnion({
  Diffing: {},
  Numbering: {changes: AdrChanges},
  Judging: {changes: AdrChanges, numbering: Schema.Array(AdrEntry)},
  Concluded: {outcome: Outcome},
  Done: {result: Result},
})
type State = typeof State.Type

interface NextInput {
  readonly state: State
  readonly input: Input
}

interface JudgeInput {
  readonly changes: AdrChanges
  readonly numbering: readonly AdrEntry[]
}

class JudgeGuidanceUnavailable extends Schema.TaggedError<JudgeGuidanceUnavailable>()(
  'AdrReview.JudgeGuidanceUnavailable',
  {message: Schema.String}
) {}

function concluded(outcome: Outcome) {
  return State.cases.Concluded.make({outcome})
}

/**
 * A CI job that publishes replays the review job's Steps, so a Step the review
 * job left no record of means that job did not finish: the review did not
 * complete, which the comment says, and the job's log says why.
 */
function unfinished(missing: StepRecordMissing) {
  return Effect.gen(function* () {
    const steps = yield* Workflow.Steps
    if (Option.isNone(steps)) return yield* missing
    return concluded(
      Outcome.cases.NotRun.make({
        reason: `The review job left no record of its ${missing.step} Step, so it did not finish. Its log says why.`,
      })
    )
  })
}

/**
 * Runs the adr-critic as the Judge Step, in a workspace that holds only the
 * changed ADRs and the diff inputs, opened only when the Step runs, so a
 * replay needs none; its report is redacted before it is recorded.
 */
const judge = Effect.fn('AdrReview.judge')(function* (judgeInput: JudgeInput) {
  const {changes, numbering} = judgeInput
  const workflow = yield* Workflow
  const adr = yield* Adr
  const host = yield* AgentHost
  const agents = yield* DomainSpecificAgents
  const cwd = yield* Workflow.Directory
  const {key, agent} = yield* agents.join({agent: Adr.critic.id})
  const report = yield* workflow.step(
    {
      name: 'judge',
      input: {changes, agent: key},
      success: CriticReport,
      version: 1,
    },
    Effect.gen(function* () {
      if (agent.guidanceError !== undefined)
        return yield* new JudgeGuidanceUnavailable({
          message: agent.guidanceError,
        })
      const secrets = yield* AgentHost.secrets
      const workspace = yield* adr.workspace({cwd, changes})
      const judged = yield* host.run(Adr.criticSession({workspace, changes}))
      return Adr.redacted({report: judged, secrets})
    }).pipe(Effect.scoped)
  )
  return concluded(Adr.conclude({changes, numbering, report}))
})

/** Not completing a judgment fails the check, as a missing report does. */
function notRun(error: Error) {
  return Effect.gen(function* () {
    const secrets = yield* AgentHost.secrets
    const reason = Adr.redactedReason({reason: error.message, secrets})
    yield* Effect.logWarning(`The adr-critic did not judge: ${reason}`)
    return concluded(Outcome.cases.NotRun.make({reason}))
  })
}

interface PublishingInput {
  readonly publish: Publish
  readonly outcome: Outcome
}

/**
 * Publishes on a live read of the pull request, never a record of one
 * (ADR-0016), and only the job that runs Publish reads it: a job that selects
 * other Steps has no record to replay, so it hands Publish on.
 */
const publishing = Effect.fn('AdrReview.publishing')(function* (
  input: PublishingInput
) {
  const {publish, outcome} = input
  const workflow = yield* Workflow
  const adr = yield* Adr
  const cwd = yield* Workflow.Directory
  const steps = yield* Workflow.Steps
  const options = {name: 'publish', success: Published, version: 2}
  if (Option.isSome(steps) && !steps.value.includes(options.name))
    return yield* workflow.step(
      {...options, input: {publish, outcome}},
      Effect.die(new Error('A job that hands Publish on never runs it.'))
    )
  const {number, bot} = publish
  const live = yield* adr.live({
    cwd,
    number,
    ...(bot === undefined ? {} : {bot}),
  })
  return yield* workflow.step(
    {...options, input: {publish, outcome, live}},
    adr.publish({cwd, ...publish, outcome, live})
  )
})

const next = Effect.fn('AdrReview.next')(function* (machine: NextInput) {
  const {state, input} = machine
  const workflow = yield* Workflow
  const adr = yield* Adr
  const cwd = yield* Workflow.Directory

  return yield* Match.valueTags(state, {
    Diffing: () =>
      workflow
        .step(
          {name: 'diff', input: input.target, success: AdrChanges, version: 1},
          adr.diff({cwd, target: input.target})
        )
        .pipe(
          Effect.map(changes => {
            if (changes.changes.length === 0)
              return concluded(Outcome.cases.NoChanges.make({}))
            if (input.skip !== undefined)
              return concluded(Outcome.cases.Skipped.make({reason: input.skip}))
            return State.cases.Numbering.make({changes})
          }),
          Effect.catchTag('Workflow.StepRecordMissing', unfinished)
        ),
    Numbering: ({changes}) =>
      workflow
        .step(
          {
            name: 'numbering',
            input: changes,
            success: Schema.Array(AdrEntry),
            version: 1,
          },
          adr.numbering({cwd, changes})
        )
        .pipe(
          Effect.map(numbering =>
            State.cases.Judging.make({changes, numbering})
          ),
          Effect.catchTag('Workflow.StepRecordMissing', unfinished)
        ),
    Judging: ({changes, numbering}) =>
      judge({changes, numbering}).pipe(
        Effect.catchTags({
          'AgentHost.StepIncomplete': notRun,
          'AgentHost.HostFailed': notRun,
          'AdrReview.JudgeGuidanceUnavailable': notRun,
          'OpenCodeService.Unavailable': notRun,
          'Workflow.StepRecordMissing': unfinished,
        })
      ),
    Concluded: ({outcome}) =>
      Effect.gen(function* () {
        const report = yield* workflow.artifact({
          name: 'adr-review.md',
          text: Adr.markdown(outcome),
        })
        const {publish} = input
        if (publish === undefined)
          return State.cases.Done.make({result: {outcome, report}})
        const published = yield* publishing({publish, outcome})
        return State.cases.Done.make({result: {outcome, report, published}})
      }),
    Done: current => Effect.succeed(current),
  })
})

const run = Effect.fn('AdrReview.run')(function* (input: Input) {
  const profile = yield* DomainSpecificAgents.Profile
  if (input.publish !== undefined && profile !== 'ci')
    return yield* new PublishNeedsCi({profile})
  let state: State = State.cases.Diffing.make({})
  while (state._tag !== 'Done') state = yield* next({state, input})
  return state.result
})

export const AdrReview = {
  name: 'adr-review',
  summary:
    'Review the ADRs the working tree or a pull request changes against trusted ADR guidance, with the adr-critic, and in CI publish the verdict',
  input: Input,
  result: Result,
  run,
} satisfies WorkflowDefinition<typeof Input, typeof Result>
