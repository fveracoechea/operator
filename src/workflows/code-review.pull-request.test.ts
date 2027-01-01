import type {RunInput} from '../modules/agent-host/main.ts'
import type {
  ProfileName,
  ReportSchema,
} from '../modules/domain-specific-agents/main.ts'
import type {PostReviewInput} from '../modules/github/main.ts'
import type {ReviewEvent} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'

import {layerWith, pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Sha} from '../modules/git/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

interface ReviewInput {
  readonly cwd: string
  readonly post?: boolean
  readonly event?: ReviewEvent
  readonly profile?: ProfileName
}

/** Runs the code-review Workflow on pull request 7 of the clone in `cwd`. */
const reviewPull = Effect.fn('CodeReviewPullTest.reviewPull')(function* (
  input: ReviewInput
) {
  const {cwd, post, event, profile = 'local'} = input
  const workflow = yield* Workflow
  return yield* workflow
    .run({
      definition: CodeReview,
      input: {
        target: {_tag: 'PullRequest', number: 7},
        ...(post === undefined ? {} : {post}),
        ...(event === undefined ? {} : {event}),
      },
    })
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(DomainSpecificAgents.Profile, profile)
    )
})

/** Pull request 7 adds `b.tsx`, and the base sets no `gate.commands`. */
const ungated = GitTest.clone([
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const B = () => null\\n' > b.tsx",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

/**
 * Pull request 7 adds `b.tsx`, and the base's gate command rewrites the
 * tracked `a.ts`, as an install or a fix does.
 */
const rewriting = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["echo fixed >> a.ts"]}}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const B = () => null\\n' > b.tsx",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

describe('CodeReview on a pull request', () => {
  test('reviews the fetched head, then stops awaiting approval and posts nothing', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* reviewPull({cwd})
        expect(run.result).toMatchObject({
          _tag: 'AwaitingApproval',
          draft: {event: 'REQUEST_CHANGES'},
        })
        expect(calls).toHaveLength(5)
        expect(calls[0]?.prompt).toContain('pull request #7')
        expect(posted).toEqual([])
      }),
    })
  })

  test('stops before any Reviewer when the head commit checks fail', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls,
        posted,
        checks: {_tag: 'Failed', check: 'Lint', conclusion: 'failure'},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* reviewPull({cwd, profile: 'ci'})
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {
            _tag: 'ChecksNotPassed',
            checks: {_tag: 'Failed', check: 'Lint', conclusion: 'failure'},
          },
        })
        expect(calls).toEqual([])
      }),
    })
  })
})

describe('CodeReview on a pull request with the local Profile', () => {
  test('records the exact head and trusted merge-base for reproducing a failed gate', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone([
          'mkdir -p .github',
          `printf '%s' '{"gate":{"commands":["NODE_ENV=test test -f pr-file","NODE_ENV=production test -f pr-file && exit 31"]}}' > .github/agent-review.json`,
          'git add -A',
          'git commit -q -m base',
          'git switch -q -c feature',
          `printf '%s' '{"gate":{"commands":["exit 99"]}}' > .github/agent-review.json`,
          'touch pr-file',
          'git add -A',
          'git commit -q -m feature',
          'git update-ref refs/pull/7/head HEAD',
          'git switch -q main',
        ])
        const base = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
        const head = yield* GitTest.shell({
          cwd,
          script: 'git ls-remote origin refs/pull/7/head | cut -f1',
        })
        const run = yield* reviewPull({cwd})
        expect(run.result).toMatchObject({
          _tag: 'Stopped',
          reason: {
            _tag: 'GateFailed',
            exitCode: 31,
            head,
            base,
            commandIndex: 2,
          },
        })
        if (run.result._tag !== 'Stopped')
          throw new Error('the review did not stop')
        const summary = Review.stopSummary({
          name: CodeReview.name,
          reason: run.result.reason,
        })
        expect(summary).toContain(`at the merge-base \`${base}\``)
        expect(summary).toContain('entry 2 of `gate.commands`')
        expect(summary).toContain(
          `recreate it at the reviewed head \`${head}\``
        )
        expect(calls).toEqual([])
      }),
    })
  })

  test('runs gate.commands on the pull request head instead of waiting for its checks', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls,
        posted,
        checks: {_tag: 'Failed', check: 'Lint', conclusion: 'failure'},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* reviewPull({cwd, profile: 'local'})
        expect(run.result).toMatchObject({_tag: 'AwaitingApproval'})
        expect(calls).toHaveLength(5)
      }),
    })
  })

  test('with no gate.commands configured stops with NoGateCommands before any Reviewer', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* ungated
        const run = yield* reviewPull({cwd, profile: 'local'})
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {_tag: 'NoGateCommands'},
        })
        expect(calls).toEqual([])
      }),
    })
  })

  test('a gate command that rewrites a tracked file leaves every Reviewer its own worktree of the head commit, so each completes', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* rewriting
        const run = yield* reviewPull({cwd, profile: 'local'})
        expect(run.result).toMatchObject({
          _tag: 'AwaitingApproval',
          draft: {completed: 5, planned: 5},
        })
      }),
    })
  })
})

describe('CodeReview --post', () => {
  test('skips approval and posts every finding with no hidden marker, requesting changes on a blocker', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const head = yield* GitTest.shell({
          cwd,
          script: 'git rev-parse origin/feature',
        })
        const run = yield* reviewPull({cwd, post: true})
        const [post] = posted
        const texts = [
          post?.review.body ?? '',
          ...(post?.review.comments ?? []).map(({body}) => body),
        ]
        expect(run.result).toMatchObject({
          _tag: 'Published',
          published: {
            event: 'REQUEST_CHANGES',
            comments: 2,
            ownPullRequest: false,
          },
        })
        expect(posted).toHaveLength(1)
        expect(post?.review.commit).toBe(Sha.make(head))
        expect(post?.review.comments.map(({path}) => path)).toEqual([
          'a.ts',
          'b.tsx',
        ])
        for (const text of texts) {
          expect(text).not.toContain('<!--')
          expect(text).not.toContain('agent-review')
        }
      }),
    })
  })

  test('approves a review with no blocker', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted, clean: true}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* reviewPull({cwd, post: true})
        expect(posted[0]?.review.event).toBe('APPROVE')
      }),
    })
  })

  test('posts the event --event names instead of the default', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* reviewPull({cwd, post: true, event: 'COMMENT'})
        expect(posted[0]?.review.event).toBe('COMMENT')
      }),
    })
  })

  test("posts a comment on the developer's own pull request, and says why", async () => {
    const calls: RunInput<ReportSchema>[] = []
    const posted: PostReviewInput[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted, viewer: 'ana'}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* reviewPull({cwd, post: true})
        expect(posted[0]?.review.event).toBe('COMMENT')
        expect(posted[0]?.review.body).toContain(
          'does not let the author of a pull request'
        )
        expect(run.result).toMatchObject({
          _tag: 'Published',
          published: {
            event: 'COMMENT',
            intended: 'REQUEST_CHANGES',
            ownPullRequest: true,
          },
        })
      }),
    })
  })

  test('fails to decode with a working tree target, before any Step runs', () => {
    const decoded = Schema.decodeExit(CodeReview.input)({
      target: {_tag: 'WorkingTree'},
      post: true,
    })
    expect(decoded._tag).toBe('Failure')
    expect(String(decoded)).toContain('--post')
  })
})

/**
 * Pull request 7 adds `b.tsx` with mutation testing on, and `main` moves past
 * its base with `c.ts`, so the developer's checkout holds code it does not.
 */
const mutated = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["true"]}, "mutation-testing": true, "mutation-install": "true"}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const B = () => null\\n' > b.tsx",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
  "printf 'export const c = 1\\n' > c.ts",
  'git add -A',
  'git commit -q -m later',
])

interface Mutated {
  readonly root: string
  readonly hasHead: boolean
}

/** Mutation testing that keeps where each shard ran, and finds nothing. */
function mutationAt(roots: Mutated[]) {
  return Layer.mock(MutationTesting, {
    run: ({root}) =>
      Effect.gen(function* () {
        const hasHead = yield* Files.exists(`${root}/b.tsx`)
        roots.push({root, hasHead})
        return {
          dealt: 0,
          survivors: [],
          untested: [],
          notTested: [],
          failures: [],
          detected: 0,
          timings: {},
          breakAt: 100,
          selection: 'focused',
        }
      }),
    readTimings: () => Effect.succeed({}),
    writeTimings: () => Effect.void,
  })
}

describe('CodeReview mutation testing on a pull request', () => {
  test('runs on the head worktree with the local Profile, not the checkout on main', async () => {
    const roots: Mutated[] = []
    await EffectTest.runLive({
      layer: layerWith({calls: [], posted: [], testing: mutationAt(roots)}),
      effect: Effect.gen(function* () {
        const cwd = yield* mutated
        yield* reviewPull({cwd, profile: 'local'})
        expect(roots).toHaveLength(1)
        expect(roots[0]?.root).not.toBe(cwd)
        expect(roots[0]?.hasHead).toBe(true)
      }),
    })
  })

  test('runs on the checkout with the ci Profile, which CI checks out at the head', async () => {
    const roots: Mutated[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls: [],
        posted: [],
        checks: {_tag: 'Passed', checks: []},
        testing: mutationAt(roots),
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* mutated
        yield* reviewPull({cwd, profile: 'ci'})
        expect(roots.map(({root}) => root)).toEqual([cwd])
      }),
    })
  })
})
