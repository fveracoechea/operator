import type {AgentKey} from '../../src/modules/domain-specific-agents/main.ts'
import type {FileRanges, Sha, Worktree} from '../../src/modules/git/main.ts'
import type {ReviewerPlan, Settings} from '../../src/modules/review/main.ts'
import type {WorkflowDefinition} from '../../src/modules/workflow/main.ts'
import type {Fixture, Outcome} from './judge.ts'
import type {Repo} from './scratch.ts'

import {Config, Context, Effect, Layer, Match, Schema, Semaphore} from 'effect'

import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {Git} from '../../src/modules/git/main.ts'
import {Snapshot} from '../../src/modules/review-target/main.ts'
import {Review, ReviewerReport} from '../../src/modules/review/main.ts'
import {Workflow} from '../../src/modules/workflow/main.ts'
import {Judged, Mode, hit, judge, markdown} from './judge.ts'
import {Scratch} from './scratch.ts'
import {FixtureId, SmokeSet} from './smoke-set.ts'

/** Reviewer sessions that run at once, across every scratch repo. */
const CONCURRENCY = 4

const Input = Schema.Struct({
  fixtures: Schema.Array(FixtureId),
  mode: Mode,
})
type Input = typeof Input.Type

/**
 * The Review each Reviewer's scratch repo runs under, built once per repo,
 * because an embedded host loads its skills once, from the base worktree of
 * its first session.
 */
const ReviewLayer = Context.Reference<
  Layer.Layer<Review, never, DomainSpecificAgents>
>('operator/tooling/opinion-fixtures/ReviewLayer', {
  defaultValue: () => Review.layer,
})

interface Shared {
  readonly repo: Repo
  readonly base: Worktree
  readonly baseTree: Sha
  readonly settings: Settings
  readonly agent: AgentKey
  readonly mode: Mode
  readonly sessions: Semaphore.Semaphore
}

/**
 * Lets every branch settle before it fails with the first failure or defect,
 * so neither interrupts another Reviewer Step before it writes its Step
 * Record.
 */
function settleAll<A, B, E, R>(
  items: Iterable<A>,
  run: (item: A) => Effect.Effect<B, E, R>
) {
  return Effect.forEach(items, item => Effect.exit(run(item)), {
    concurrency: 'unbounded',
  }).pipe(Effect.flatMap(exits => Effect.all(exits)))
}

interface AttemptInput {
  readonly fixture: Fixture
  readonly sample: number
  readonly plan: ReviewerPlan
  readonly files: readonly FileRanges[]
  readonly snapshot: Snapshot
  readonly head: Worktree
  readonly headTree: Sha
  readonly shared: Shared
}

/**
 * One attempt or sample as its own Reviewer Step, keyed by its sample index,
 * so a rerun replays it; a Reviewer that gives no report misses and writes no
 * record.
 */
const attempt = Effect.fn('OpinionFixtures.attempt')(function* (
  input: AttemptInput
) {
  const {fixture, sample, plan, files, snapshot, head, headTree, shared} = input
  const workflow = yield* Workflow
  const review = yield* Review
  const outcome: Outcome = yield* workflow
    .step(
      {
        name: fixture.reviewer,
        input: {
          fixture: fixture.id,
          sample,
          baseTree: shared.baseTree,
          headTree,
          plan,
          agent: shared.agent,
        },
        success: ReviewerReport,
        version: 1,
      },
      review
        .review({
          reviewer: plan,
          files,
          snapshot,
          worktrees: {head, base: shared.base},
        })
        .pipe(Semaphore.withPermits(shared.sessions, 1))
    )
    .pipe(
      Effect.map(report => ({_tag: 'Reported', sample, report}) as const),
      Effect.catchTags({
        'AgentHost.StepIncomplete': ({reason}) =>
          Effect.succeed({_tag: 'Incomplete', sample, reason} as const),
        'ReviewTarget.TreeChanged': () =>
          Effect.succeed({
            _tag: 'Incomplete',
            sample,
            reason: 'tree-changed',
          } as const),
      })
    )
  const result =
    outcome._tag === 'Incomplete'
      ? `gave no report (${outcome.reason})`
      : hit({fixture, report: outcome.report})
        ? 'hit'
        : 'missed'
  yield* Effect.logInfo(`${fixture.id} sample ${sample} ${result}`)
  return outcome
})

type Attempt = Omit<AttemptInput, 'sample'>

/** Attempts run one after another until one hits, and samples all at once. */
const outcomesOf = Effect.fn('OpinionFixtures.outcomesOf')(function* (
  input: Attempt
) {
  const {fixture, shared} = input
  return yield* Match.valueTags(shared.mode, {
    Attempts: ({count}) =>
      Effect.gen(function* () {
        const outcomes: Outcome[] = []
        for (let sample = 1; sample <= count; sample += 1) {
          const outcome = yield* attempt({...input, sample})
          outcomes.push(outcome)
          if (
            outcome._tag === 'Reported' &&
            hit({fixture, report: outcome.report})
          )
            break
        }
        return outcomes
      }),
    Samples: ({count}) =>
      settleAll(
        Array.from({length: count}, (_, index) => index + 1),
        sample => attempt({...input, sample})
      ),
  })
})

interface FixtureInput {
  readonly fixture: Fixture
  readonly shared: Shared
}

const runFixture = Effect.fn('OpinionFixtures.runFixture')(function* (
  input: FixtureInput
) {
  const {fixture, shared} = input
  const git = yield* Git
  const review = yield* Review
  const {repo} = shared
  const commit = repo.heads[fixture.kind]
  if (commit === undefined)
    return yield* Effect.die(new Error(`${fixture.id} has no head commit`))
  const head = yield* git.worktree({cwd: repo.cwd, commit})
  const added = yield* git.addedRanges({
    cwd: repo.cwd,
    from: repo.base,
    to: commit,
  })
  const planned = yield* review.plan({files: added, settings: shared.settings})
  const plan = planned.reviewers.find(
    ({reviewer}) => reviewer === fixture.reviewer
  )
  if (plan === undefined)
    return yield* Effect.die(new Error(`${fixture.reviewer} has no plan`))
  const snapshot = Snapshot.cases.WorkingTree.make({
    head: commit,
    base: repo.base,
    baseBranch: 'main',
    files: planned.files,
  })
  const headTree = yield* git.treeHash({cwd: head.path})
  const outcomes = yield* outcomesOf({
    fixture,
    plan,
    files: planned.files,
    snapshot,
    head,
    headTree,
    shared,
  })
  return {fixture, outcomes}
}, Effect.scoped)

interface ReviewerInput {
  readonly fixtures: readonly Fixture[]
  readonly mode: Mode
  readonly sessions: Semaphore.Semaphore
}

/**
 * A Reviewer's fixtures in one scratch repo, whose base worktree every session
 * shares, under one embedded host.
 */
const runReviewer = Effect.fn('OpinionFixtures.runReviewer')(function* (
  input: ReviewerInput
) {
  const {fixtures, mode, sessions} = input
  const [first] = fixtures
  if (first === undefined) return []
  const layer = yield* ReviewLayer
  return yield* Effect.gen(function* () {
    const git = yield* Git
    const review = yield* Review
    const agents = yield* DomainSpecificAgents
    const repo = yield* Scratch.repo({
      reviewer: first.reviewer,
      kinds: fixtures.map(({kind}) => kind),
    })
    const base = yield* git.worktree({cwd: repo.cwd, commit: repo.base})
    const settings = yield* review.settings({cwd: base.path})
    const agent = Review.roster.find(({id}) => id === first.reviewer)?.agent
    if (agent === undefined)
      return yield* Effect.die(new Error(`${first.reviewer} has no agent`))
    const {key} = yield* agents.join({agent})
    const baseTree = yield* git.treeHash({cwd: base.path})
    const shared = {repo, base, baseTree, settings, agent: key, mode, sessions}
    return yield* settleAll(fixtures, fixture => runFixture({fixture, shared}))
  }).pipe(Effect.scoped, Effect.provide(layer))
})

function byReviewer(fixtures: readonly Fixture[]) {
  const reviewers = [...new Set(fixtures.map(({reviewer}) => reviewer))]
  return reviewers.map(reviewer =>
    fixtures.filter(fixture => fixture.reviewer === reviewer)
  )
}

/**
 * The API key, as the opinion-fixtures job runs, unless `OPERATOR_MODEL_SOURCE`
 * puts a local run on the developer's subscription.
 */
const FixtureModelSource = DomainSpecificAgents.modelSourceVariable.pipe(
  Config.withDefault('api-key' as const)
)

const run = Effect.fn('OpinionFixtures.run')(
  function* (input: Input) {
    const workflow = yield* Workflow
    const all = yield* SmokeSet.load
    const fixtures = SmokeSet.pick({fixtures: all, ids: input.fixtures})
    const sessions = yield* Semaphore.make(CONCURRENCY)
    const reviewed = yield* settleAll(byReviewer(fixtures), group =>
      runReviewer({fixtures: group, mode: input.mode, sessions})
    )
    const judged = judge({mode: input.mode, fixtures: reviewed.flat()})
    yield* workflow.artifact({name: 'report.md', text: markdown(judged)})
    return judged
  },
  Effect.provideService(DomainSpecificAgents.Profile, 'ci'),
  Effect.provideServiceEffect(
    DomainSpecificAgents.ModelSource,
    FixtureModelSource
  )
)

/**
 * Each Reviewer reviews the flag and pass diffs of its
 * smoke-set opinion in a scratch repo built from this operator, with the
 * code-review plan and Reviewer Step under the ci Profile, and a plain judge
 * reads the reports.
 */
const definition = {
  name: 'opinion-fixtures',
  summary:
    'Run the smoke set of opinion fixtures through the Reviewers, and judge each report',
  input: Input,
  result: Judged,
  run,
} satisfies WorkflowDefinition<typeof Input, typeof Judged>

/**
 * The opinion fixtures Workflow, and the Review Layer each scratch repo runs
 * under, which a test swaps for one on a fake host.
 */
export const OpinionFixtures = {...definition, ReviewLayer}
