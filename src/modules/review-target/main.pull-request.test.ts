import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {ReviewTarget, Target} from './main.ts'

const {shell} = GitTest

/**
 * A clone of an origin where pull request 7 adds `b.ts` and edits `a.ts` on a
 * branch forked from `main`, after which `main` changed the last line of
 * `a.ts`; the clone knows neither the pull request nor `main`'s later commit.
 */
const pulled = Effect.fn('ReviewTargetTest.pulled')(function* () {
  const cwd = yield* GitTest.clone([
    "printf 'one\\ntwo\\nthree\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  const origin = `${cwd}/../origin`
  const fork = yield* shell({cwd: origin, script: 'git rev-parse HEAD'})
  const head = yield* shell({
    cwd: origin,
    script: [
      'git switch -q -c feature',
      "printf 'one\\nTWO\\nthree\\n' > a.ts",
      "printf 'b\\n' > b.ts",
      'git add -A',
      'git commit -q -m feature',
      'git update-ref refs/pull/7/head HEAD',
      'git switch -q main',
      "printf 'one\\ntwo\\nTHREE\\n' > a.ts",
      'git commit -q -am later',
      'git rev-parse refs/pull/7/head',
    ].join('\n'),
  })
  return {cwd, fork, head: Sha.make(head)}
})

const pullLayer = ReviewTarget.layerNoDeps.pipe(
  Layer.provide([
    Git.layer,
    GitHub.layerTest({
      pulls: [
        {
          pull: {
            number: 7,
            title: 'Feature',
            url: 'https://github.com/o/r/pull/7',
            author: 'ana',
            headSha: Sha.make('f'.repeat(40)),
            baseBranch: 'main',
            viewerDidAuthor: false,
          },
        },
      ],
    }),
  ])
)

describe('ReviewTarget.snapshot of a PullRequest', () => {
  test("fetches the pull request's head and diffs it against the merge-base with its base branch, leaving the checkout alone", async () =>
    EffectTest.runLive({
      layer: pullLayer,
      effect: Effect.gen(function* () {
        const {cwd, fork, head} = yield* pulled()
        const forkSha = Sha.make(fork)
        const before = yield* shell({cwd, script: 'git rev-parse HEAD'})
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd,
          target: Target.cases.PullRequest.make({number: 7}),
        })
        const after = yield* shell({
          cwd,
          script: 'git rev-parse HEAD; git status --porcelain',
        })
        expect(snapshot).toEqual({
          _tag: 'PullRequest',
          number: 7,
          head,
          base: forkSha,
          baseBranch: 'main',
          files: [
            {path: 'a.ts', ranges: [{start: 2, end: 2}]},
            {path: 'b.ts', ranges: [{start: 1, end: 1}]},
          ],
        })
        expect(after).toBe(before)
      }),
    }))

  test('finds the base in a single-branch clone, which tracks no base branch', async () =>
    EffectTest.runLive({
      layer: pullLayer,
      effect: Effect.gen(function* () {
        const {cwd: clone, fork, head} = yield* pulled()
        const cwd = `${clone}/../single`
        yield* shell({
          cwd: clone,
          script: `git clone -q --single-branch --branch feature ../origin '${cwd}'`,
        })
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd,
          target: Target.cases.PullRequest.make({number: 7}),
        })
        expect(snapshot).toMatchObject({head, base: Sha.make(fork)})
      }),
    }))

  test('opens the fetched head and the merge-base as worktrees', async () =>
    EffectTest.runLive({
      layer: pullLayer,
      effect: Effect.gen(function* () {
        const {cwd, head} = yield* pulled()
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd,
          target: Target.cases.PullRequest.make({number: 7}),
        })
        const worktrees = yield* targets.worktrees({cwd, snapshot})
        const files = yield* Effect.forEach(
          [worktrees.head.path, worktrees.base.path],
          path => shell({cwd: path, script: 'cat a.ts'}),
          {concurrency: 1}
        )
        expect(worktrees.head.commit).toBe(head)
        expect(files).toEqual(['one\nTWO\nthree', 'one\ntwo\nthree'])
      }),
    }))

  test('fails on a pull request GitHub does not know', async () =>
    EffectTest.runLive({
      layer: pullLayer,
      effect: Effect.gen(function* () {
        const {cwd} = yield* pulled()
        const targets = yield* ReviewTarget
        const error = yield* targets
          .snapshot({cwd, target: Target.cases.PullRequest.make({number: 8})})
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'not-found',
        })
      }),
    }))
})
