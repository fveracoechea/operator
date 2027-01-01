import type {Checks} from '../github/main.ts'
import type {Settings} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget, Snapshot} from '../review-target/main.ts'
import {Review} from './main.ts'

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

function layerWith(checks?: Checks) {
  return Review.layerNoDeps.pipe(
    Layer.provide([
      Layer.mock(AgentHost, {}),
      Layer.mock(CommentSicko, {}),
      Layer.mock(ReviewTarget, {}),
      Layer.mock(Git, {}),
      Layer.mock(MutationTesting, {}),
      GitHub.layerTest({
        pulls: [
          {
            pull: {
              number: 7,
              title: 'Feature',
              url: 'https://github.com/o/r/pull/7',
              author: 'ana',
              headSha: HEAD,
              baseBranch: 'main',
            },
            ...(checks === undefined ? {} : {checks}),
          },
        ],
      }),
    ])
  )
}

const layer = layerWith()

const workingTree = Snapshot.cases.WorkingTree.make({
  head: HEAD,
  base: HEAD,
  baseBranch: 'main',
  files: [],
})

const pullRequest = Snapshot.cases.PullRequest.make({
  number: 7,
  head: HEAD,
  base: HEAD,
  baseBranch: 'main',
  files: [],
})

interface GateInFolderInput {
  readonly settings: Settings
}

const gateInFolder = Effect.fn('ReviewGateTest.gateInFolder')(function* (
  input: GateInFolderInput
) {
  const cwd = yield* Files.tempFolder
  const review = yield* Review
  const gate = yield* review.gate({
    cwd,
    settings: input.settings,
    snapshot: workingTree,
    headWorktree: cwd,
  })
  return {cwd, gate}
})

describe('Review.settings', () => {
  test('decodes .github/agent-review.json in the folder it is given', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        yield* Files.writeText({
          path: `${cwd}/.github/agent-review.json`,
          text: '{"gate": {"commands": ["bun run lint"]}}',
        })
        const review = yield* Review
        const settings = yield* review.settings({cwd})
        expect(settings).toEqual({gate: {commands: ['bun run lint']}})
      }),
    }))

  test('a folder with no settings file has no settings', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const review = yield* Review
        const settings = yield* review.settings({cwd})
        expect(settings).toEqual({})
      }),
    }))

  test('a settings file with a key 3.0.0 dropped fails', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        yield* Files.writeText({
          path: `${cwd}/.github/agent-review.json`,
          text: '{"exclude": ["dist/**"]}',
        })
        const review = yield* Review
        const error = yield* review.settings({cwd}).pipe(Effect.flip)
        expect(error._tag).toBe('Review.InvalidSettings')
      }),
    }))
})

describe('Review.gate', () => {
  test.each([{}, {gate: {commands: []}}])(
    'is not configured with no gate commands, so it runs nothing',
    async settings =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const {gate} = yield* gateInFolder({settings})
          expect(gate).toEqual({_tag: 'NotConfigured'})
        }),
      })
  )

  test('runs each command in the folder, in order, and passes when all pass', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const commands = ['echo one > ran', 'echo two >> ran']
        const {cwd, gate} = yield* gateInFolder({settings: {gate: {commands}}})
        const ran = yield* Files.readText(`${cwd}/ran`)
        expect(gate).toEqual({_tag: 'Passed', commands})
        expect(ran).toEqual(Option.some('one\ntwo\n'))
      }),
    }))

  test('stops at the first command that fails, with its exit code and output', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const commands = [
          'echo checking; echo broken >&2; exit 3',
          'touch never',
        ]
        const cwd = yield* Files.tempFolder
        const review = yield* Review
        const error = yield* review
          .gate({
            cwd,
            settings: {gate: {commands}},
            snapshot: workingTree,
            headWorktree: cwd,
          })
          .pipe(Effect.flip)
        const never = yield* Files.exists(`${cwd}/never`)
        expect(error).toMatchObject({
          _tag: 'Review.GateFailed',
          command: commands[0],
          exitCode: 3,
        })
        if (error._tag === 'Review.GateFailed')
          expect(error.log).toContain('broken')
        expect(never).toBe(false)
      }),
    }))

  test('stops safely when Bash cannot start in the gate directory', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const cwd = `${root}/missing-gate-directory`
        const review = yield* Review
        const error = yield* review
          .gate({
            cwd,
            settings: {gate: {commands: ['exit 7']}},
            snapshot: workingTree,
            headWorktree: cwd,
          })
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'Review.GateFailed',
          command: 'exit 7',
          exitCode: 126,
          started: false,
        })
        if (error._tag !== 'Review.GateFailed')
          throw new Error('the gate did not fail')
        expect(error.detail).toContain('Bash is installed and on PATH')
        expect(error.log).toBeUndefined()
      }),
    }))
})

describe('Review.gate on a pull request', () => {
  test("waits for the head commit's checks, and passes with the checks that passed", async () =>
    EffectTest.run({
      layer: layerWith({_tag: 'Passed', checks: ['Lint']}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const gate = yield* review.gate({
          cwd: '/repo',
          settings: {gate: {commands: ['exit 1']}},
          snapshot: pullRequest,
          headWorktree: '/repo',
        })
        expect(gate).toEqual({_tag: 'ChecksPassed', checks: ['Lint']})
      }),
    }))

  test('waits for no check when wait-for-checks is off', async () =>
    EffectTest.run({
      layer: layerWith({_tag: 'Failed', check: 'Lint', conclusion: 'failure'}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const gate = yield* review.gate({
          cwd: '/repo',
          settings: {'wait-for-checks': false},
          snapshot: pullRequest,
          headWorktree: '/repo',
        })
        expect(gate).toEqual({_tag: 'Skipped'})
      }),
    }))

  test.each([
    {_tag: 'Failed', check: 'Lint', conclusion: 'failure'},
    {_tag: 'Missing', names: ['Typecheck']},
    {_tag: 'TimedOut', pending: ['Lint']},
  ] satisfies Checks[])(
    'fails with ChecksNotPassed when the checks decide $_tag, so no record keeps it',
    async checks =>
      EffectTest.run({
        layer: layerWith(checks),
        effect: Effect.gen(function* () {
          const review = yield* Review
          const error = yield* review
            .gate({
              cwd: '/repo',
              settings: {'quality-checks': ['Lint', 'Typecheck']},
              snapshot: pullRequest,
              headWorktree: '/repo',
            })
            .pipe(Effect.flip)
          expect(error).toMatchObject({_tag: 'Review.ChecksNotPassed', checks})
        }),
      })
  )

  test('waits for the checks quality-checks names, or the default match with none', async () => {
    const waits: unknown[] = []
    return EffectTest.run({
      layer: Review.layerNoDeps.pipe(
        Layer.provide([
          Layer.mock(AgentHost, {}),
          Layer.mock(CommentSicko, {}),
          Layer.mock(ReviewTarget, {}),
          Layer.mock(Git, {}),
          Layer.mock(MutationTesting, {}),
          Layer.mock(GitHub, {
            waitForChecks: wait => {
              waits.push(wait)
              return Effect.succeed({_tag: 'Passed', checks: []})
            },
          }),
        ])
      ),
      effect: Effect.gen(function* () {
        const review = yield* Review
        yield* review.gate({
          cwd: '/repo',
          settings: {'quality-checks': ['Lint']},
          snapshot: pullRequest,
          headWorktree: '/repo',
        })
        yield* review.gate({
          cwd: '/repo',
          settings: {},
          snapshot: pullRequest,
          headWorktree: '/repo',
        })
        expect(waits).toEqual([
          {cwd: '/repo', sha: HEAD, names: ['Lint']},
          {cwd: '/repo', sha: HEAD, names: []},
        ])
      }),
    })
  })
})

describe('Review.reviewedCode', () => {
  test.each([
    {
      profile: 'local',
      snapshot: pullRequest,
      root: '/tmp/head',
      why: 'the head worktree for a pull request outside CI',
    },
    {
      profile: 'ci',
      snapshot: pullRequest,
      root: '/repo',
      why: 'the checkout for a pull request in CI',
    },
    {
      profile: 'local',
      snapshot: workingTree,
      root: '/repo',
      why: 'the checkout for a working tree',
    },
  ] as const)('is $why', async ({profile, snapshot, root}) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const code = yield* Review.reviewedCode({
          cwd: '/repo',
          snapshot,
          headWorktree: '/tmp/head',
        }).pipe(Effect.provideService(DomainSpecificAgents.Profile, profile))
        expect(code).toBe(root)
      }),
    })
  )
})
