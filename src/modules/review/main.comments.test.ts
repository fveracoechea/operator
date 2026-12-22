import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, GitFailed, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {
      worktree: () =>
        Effect.fail(
          new GitFailed({args: ['worktree', 'add'], stderr: 'no space left'})
        ),
    }),
    Layer.mock(GitHub, {}),
    Layer.mock(MutationTesting, {}),
  ])
)

const HEAD = {path: '/head', commit: Sha.make('a'.repeat(40))}

describe("Review.verify, on Comment Sicko's report", () => {
  test('a git failure posts nothing for the opt-in Reviewer, and fails no other Reviewer', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const verified = yield* review.verify({
          reviewer: {
            reviewer: 'comment-sicko',
            skills: [],
            docs: [],
            adrs: [],
          },
          report: {
            deletions: [{path: 'a.ts', text: '// noise'}],
            keeps: [],
            flags: [],
          },
          files: [{path: 'a.ts', ranges: [{start: 1, end: 2}]}],
          worktrees: {head: HEAD, base: HEAD},
        })
        expect(verified).toEqual({
          reviewer: 'comment-sicko',
          findings: [],
          outOfScope: 0,
          unanchored: [],
          adrChecks: [],
        })
      }),
    }))
})
