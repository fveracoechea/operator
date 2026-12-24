import type {GitFailed, Worktree} from '../git/main.ts'
import type {Worktrees} from '../review-target/main.ts'
import type {ReviewShape} from './main.ts'
import type {ReviewerInput} from './reviewer.ts'
import type {Verified} from './schemas.ts'
import type {ReviewSteps} from './steps.ts'
import type {VerifyInput} from './verify.ts'

import {Effect, Schema} from 'effect'

import {EffectOperations} from '../../lib/effect-operations.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko, Judged} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {approve} from './approve.ts'
import {verifyComments} from './comments.ts'
import {concludeRound} from './conclude-round.ts'
import {concludeReview} from './conclude.ts'
import {runGate} from './gate.ts'
import {mergeMutation, Mutating} from './mutation.ts'
import {planReview, vendoredIn} from './plan.ts'
import {publishRound} from './publish-round.ts'
import {publishReview} from './publish.ts'
import {readLiveRound, readPullState} from './pull-state.ts'
import {promptOf, skillFolders} from './reviewer.ts'
import {agentOf, COMMENT_SICKO, REVIEWER_TIMEOUT} from './roster.ts'
import {planRound} from './round.ts'
import {Reports} from './schemas.ts'
import {readSettings} from './settings.ts'
import {stepsOf} from './steps.ts'
import {verifyReport} from './verify.ts'

/**
 * A Reviewer's session, which runs in its own detached worktree of the head
 * with the base worktree's skills, and fails when it changed that worktree.
 */
interface OnHeadInput<A, E> {
  readonly worktrees: Worktrees
  readonly session: (head: Worktree) => Effect.Effect<A, E>
}

const isJudged = Schema.is(Judged)

const NOTHING_JUDGED: Judged = {deletions: [], keeps: [], flags: []}

/** What the opt-in Reviewer adds when git fails under it, which holds no Round. */
const NOTHING_VERIFIED: Verified = {
  reviewer: COMMENT_SICKO,
  findings: [],
  outOfScope: 0,
  unanchored: [],
  adrChecks: [],
}

export const make = Effect.gen(function* () {
  const host = yield* AgentHost
  const targets = yield* ReviewTarget
  const git = yield* Git
  const mutating = yield* EffectOperations.provide(Mutating)
  const sicko = yield* CommentSicko

  const onHead = Effect.fn('Review.onHead')(function* <A, E>(
    input: OnHeadInput<A, E>
  ) {
    const {worktrees, session} = input
    const skills = yield* skillFolders(worktrees.base.path)
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const head = yield* git.worktree({
          cwd: worktrees.head.path,
          commit: worktrees.head.commit,
        })
        const result = yield* session(head).pipe(
          Effect.provideService(AgentHost.Skills, skills)
        )
        yield* targets.checkTree(head)
        return result
      })
    )
  })

  const reviewOne = Effect.fn('Review.review')(function* (
    input: ReviewerInput
  ) {
    const {reviewer, worktrees} = input
    if (reviewer.reviewer === COMMENT_SICKO) {
      const scope = CommentSicko.scopeOf(reviewer.lines ?? input.files)
      if (CommentSicko.batches(scope).length === 0) return NOTHING_JUDGED
      return yield* onHead({
        worktrees,
        session: head =>
          sicko.judge({cwd: head.path, scope, timeout: REVIEWER_TIMEOUT}),
      })
    }
    const id = reviewer.reviewer
    return yield* onHead({
      worktrees,
      session: head =>
        host.run({
          agent: agentOf(id),
          report: Reports[id],
          cwd: head.path,
          prompt: promptOf({...input, worktrees: {...worktrees, head}}),
          timeout: REVIEWER_TIMEOUT,
          reads: [worktrees.base.path],
        }),
    })
  })

  const operations = yield* EffectOperations.provide({
    gate: runGate,
    publish: publishReview,
    readPullState,
    planRound,
    readLiveRound,
    publishRound,
    verifyComments,
  })

  const {verifyComments: comments, ...own} = operations

  function verify(input: VerifyInput): Effect.Effect<Verified, GitFailed> {
    const {report, ...rest} = input
    return isJudged(report)
      ? comments({...rest, judged: report}).pipe(
          Effect.catchTag('Git.GitFailed', failed =>
            Effect.logWarning(
              'Comment Sicko could not verify its report, so it posts nothing',
              failed
            ).pipe(Effect.as(NOTHING_VERIFIED))
          )
        )
      : verifyReport({...rest, report})
  }

  const review = {
    ...own,
    settings: readSettings,
    plan: input => {
      const vendored = vendoredIn(input)
      return Effect.logInfo(
        `The review leaves out ${vendored.length} changed ${vendored.length === 1 ? 'file' : 'files'} under the folders that vendored lists in .github/agent-review.json.`
      ).pipe(
        Effect.when(Effect.succeed(vendored.length > 0)),
        Effect.as(planReview(input))
      )
    },
    review: reviewOne,
    verify,
    verifyReports: input => {
      const {reports, ...rest} = input
      return Effect.forEach(
        reports,
        ({plan, report}) => verify({...rest, reviewer: plan, report}),
        {concurrency: 'unbounded'}
      )
    },
    mutationTimings: mutating.mutationTimings,
    mutate: mutating.mutate,
    mutateShard: mutating.mutateShard,
    mergeMutation: input => Effect.sync(() => mergeMutation(input)),
    saveMutationTimings: mutating.saveMutationTimings,
    conclude: input => Effect.sync(() => concludeReview(input)),
    approve,
    concludeRound,
  } satisfies Omit<ReviewShape, keyof ReviewSteps>

  return {
    ...review,
    ...stepsOf({review, targets, git}),
  } satisfies ReviewShape
})
