import type {WorkflowDefinition} from '../modules/workflow/main.ts'

import {Effect, Match, Option, Schema} from 'effect'

import {Files} from '../lib/files.ts'
import {
  Applied,
  CommentCount,
  CommentSicko,
  Judged,
  Scope,
  Verified,
} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {
  ReviewTarget,
  Snapshot,
  Target,
  Worktrees,
} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/**
 * `apply` writes the patch onto the working tree, `return` only to the run
 * folder.
 */
const Deliver = Schema.Literals(['apply', 'return'])

/** `apply` when the input leaves it out, as `--deliver` does. */
const DeliverOrApply = Deliver.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed('apply' as const))
)

const Input = Schema.Struct({
  target: Schema.Union([Target.cases.WorkingTree, Target.cases.Paths]),
  deliver: DeliverOrApply,
})
type Input = typeof Input.Type

const Result = Schema.Struct({
  before: CommentCount,
  judged: Judged,
  applied: Applied,
  verified: Verified,
  deliver: Deliver,
  written: Schema.Array(Schema.String),
})

const Frozen = {snapshot: Snapshot, worktrees: Worktrees}

const State = Schema.TaggedUnion({
  Snapshotting: {},
  Counting: Frozen,
  Judging: {...Frozen, scope: Scope, before: CommentCount},
  Applying: {
    ...Frozen,
    scope: Scope,
    before: CommentCount,
    judged: Judged,
  },
  Verifying: {
    ...Frozen,
    scope: Scope,
    before: CommentCount,
    judged: Judged,
    applied: Applied,
  },
  Delivering: {
    ...Frozen,
    scope: Scope,
    before: CommentCount,
    judged: Judged,
    applied: Applied,
    verified: Verified,
  },
  Done: {result: Result},
})
type State = typeof State.Type

interface NextInput {
  readonly state: State
  readonly input: Input
}

interface PathsInput {
  readonly scope: Scope
}

function pathsIn(input: PathsInput) {
  return Match.valueTags(input.scope, {
    Diff: ({files}) => files.map(({path}) => path),
    Sweep: ({paths}) => paths,
  })
}

function merged(reports: readonly Judged[]): Judged {
  return {
    deletions: reports.flatMap(({deletions}) => deletions),
    keeps: reports.flatMap(({keeps}) => keeps),
    flags: reports.flatMap(({flags}) => flags),
  }
}

interface JudgeAllInput {
  readonly snapshot: Snapshot
  readonly worktrees: Worktrees
  readonly scope: Scope
}

/**
 * One Judge Step per batch, each with its own record, so a resumed sweep only
 * judges the batches that never finished.
 */
const judgeAll = Effect.fn('CommentCleanup.judgeAll')(function* (
  input: JudgeAllInput
) {
  const {snapshot, worktrees, scope} = input
  const batches = CommentSicko.batches(scope)
  if (batches.length === 0) return merged([])
  const workflow = yield* Workflow
  const sicko = yield* CommentSicko
  const agents = yield* DomainSpecificAgents
  const {key} = yield* agents.join({agent: CommentSicko.agent.id})
  const reports = yield* Effect.forEach(
    batches,
    batch =>
      workflow.step(
        {
          name: 'judge',
          input: {commit: snapshot.head, batch, agent: key},
          success: Judged,
          version: 2,
        },
        sicko.judge({cwd: worktrees.head.path, scope: batch})
      ),
    {concurrency: 1}
  )
  return merged(reports)
})

interface DeliverInput {
  readonly state: typeof State.cases.Delivering.Type
  readonly deliver: Input['deliver']
}

/**
 * Writes `patch.diff` and `flags.md` to the run folder, then for `apply` puts
 * the patch on each file that still matches the snapshot.
 */
const deliverAll = Effect.fn('CommentCleanup.deliverAll')(function* (
  input: DeliverInput
) {
  const {state, deliver} = input
  const {snapshot, before, judged, applied, verified} = state
  const workflow = yield* Workflow
  const sicko = yield* CommentSicko
  const cwd = yield* Workflow.Directory
  const commits = {cwd, head: snapshot.head, applied: applied.commit}
  const patch = yield* sicko.patch(commits)
  yield* workflow.artifact({name: 'patch.diff', text: patch})
  yield* workflow.artifact({
    name: 'flags.md',
    text: CommentSicko.flagsMarkdown(judged.flags),
  })
  const written = yield* workflow.step(
    {
      name: 'deliver',
      input: {head: snapshot.head, applied: applied.commit, deliver},
      success: Schema.Array(Schema.String),
      version: 1,
    },
    deliver === 'apply' ? sicko.deliver(commits) : Effect.succeed([])
  )
  return State.cases.Done.make({
    result: {before, judged, applied, verified, deliver, written},
  })
})

/**
 * The folders that `.github/agent-review.json` lists as `vendored` in the
 * folder `cwd`, and none with no file.
 */
const vendoredAt = Effect.fn('CommentCleanup.vendoredAt')(function* (
  cwd: string
) {
  const text = yield* Files.readText(`${cwd}/.github/agent-review.json`)
  if (Option.isNone(text)) return []
  const settings = yield* Review.decodeSettings(text.value)
  return settings.vendored ?? []
})

/**
 * Steps the run once; leaving Snapshotting opens the worktrees in the run's
 * Scope, so a replayed Snapshot opens them again.
 */
const next = Effect.fn('CommentCleanup.next')(function* (machine: NextInput) {
  const {state, input} = machine
  const workflow = yield* Workflow
  const targets = yield* ReviewTarget
  const sicko = yield* CommentSicko
  const cwd = yield* Workflow.Directory

  return yield* Match.valueTags(state, {
    Snapshotting: () =>
      workflow
        .step(
          {
            name: 'snapshot',
            input: input.target,
            success: Snapshot,
            version: 1,
          },
          targets.snapshot({cwd, target: input.target})
        )
        .pipe(
          Effect.flatMap(snapshot =>
            targets
              .worktrees({cwd, snapshot})
              .pipe(
                Effect.map(worktrees =>
                  State.cases.Counting.make({snapshot, worktrees})
                )
              )
          )
        ),
    Counting: ({snapshot, worktrees}) =>
      vendoredAt(worktrees.base.path).pipe(
        Effect.flatMap(vendored =>
          sicko.scope({cwd: worktrees.head.path, snapshot, vendored})
        ),
        Effect.flatMap(scope => {
          const paths = pathsIn({scope})
          return workflow
            .step(
              {
                name: 'count',
                input: {commit: snapshot.head, paths},
                success: CommentCount,
                version: 2,
              },
              sicko.count({
                cwd: worktrees.head.path,
                commit: snapshot.head,
                paths,
              })
            )
            .pipe(
              Effect.map(before =>
                State.cases.Judging.make({snapshot, worktrees, scope, before})
              )
            )
        })
      ),
    Judging: ({_tag, ...current}) =>
      judgeAll(current).pipe(
        Effect.map(judged => State.cases.Applying.make({...current, judged}))
      ),
    Applying: ({_tag, ...current}) => {
      const {snapshot, worktrees, scope, judged} = current
      return workflow
        .step(
          {
            name: 'apply',
            input: {commit: snapshot.head, scope, judged},
            success: Applied,
            version: 1,
          },
          sicko.apply({worktree: worktrees.head, scope, judged})
        )
        .pipe(
          Effect.map(applied =>
            State.cases.Verifying.make({...current, applied})
          )
        )
    },
    Verifying: ({_tag, ...current}) => {
      const {snapshot, worktrees, scope, before, applied} = current
      const paths = pathsIn({scope})
      const {head} = snapshot
      return workflow
        .step(
          {
            name: 'verify',
            input: {head, applied: applied.commit, before, paths},
            success: Verified,
            version: 1,
          },
          sicko.verify({
            cwd: worktrees.head.path,
            head,
            applied: applied.commit,
            before,
            paths,
          })
        )
        .pipe(
          Effect.map(verified =>
            State.cases.Delivering.make({...current, verified})
          )
        )
    },
    Delivering: current => deliverAll({state: current, deliver: input.deliver}),
    Done: current => Effect.succeed(current),
  })
})

const run = Effect.fn('CommentCleanup.run')(function* (input: Input) {
  let state: State = State.cases.Snapshotting.make({})
  while (state._tag !== 'Done') state = yield* next({state, input})
  return state.result
}, Effect.scoped)

export const CommentCleanup = {
  name: 'comment-cleanup',
  summary: 'Delete the comments Comment Sicko judges unneeded',
  input: Input,
  result: Result,
  run,
} satisfies WorkflowDefinition<typeof Input, typeof Result>
