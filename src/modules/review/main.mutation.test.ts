import type {TestUnits} from '../mutation-testing/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {MutationIncomplete, MutationShard, Review} from './main.ts'

const mocks = Layer.mergeAll(
  Layer.mock(AgentHost, {}),
  Layer.mock(CommentSicko, {}),
  Layer.mock(ReviewTarget, {}),
  Layer.mock(Git, {}),
  Layer.mock(GitHub, {})
)

const layer = Review.layerNoDeps.pipe(
  Layer.provide([mocks, MutationTesting.layer])
)

/** Review on a fake `MutationTesting` whose every run finds `units`. */
function faked(units: TestUnits) {
  return Review.layerNoDeps.pipe(
    Layer.provide([mocks, MutationTesting.layerTest(units)])
  )
}

/** Each Stryker run takes a few seconds, and longer on a busy machine. */
const STRYKER = {timeout: 180_000}

const ADULT = String.raw`export function isAdult(age: number) {\n  return age >= 18\n}\n`

const WEAK_TEST = [
  String.raw`import {expect, test} from 'bun:test'\n`,
  String.raw`import {isAdult} from './adult'\n`,
  String.raw`test('isAdult', () => expect(isAdult(18)).toBe(true))\n`,
].join('')

/** A project on `main` that runs `bun test`, with the given commands after. */
const project = Effect.fn('ReviewMutationTest.project')(function* (
  script: readonly string[]
) {
  return yield* GitTest.repo([
    `printf '{"scripts":{"test":"bun test"}}' > package.json`,
    `printf '{"timeoutMS":60000}' > stryker.config.json`,
    String.raw`printf 'node_modules\n' > .gitignore`,
    'mkdir src',
    String.raw`printf 'export const base = 1\n' > src/base.ts`,
    'git add -A',
    'git commit -q -m base',
    ...script,
  ])
})

const sha = Effect.fn('ReviewMutationTest.sha')(function* (
  cwd: string,
  ref: string
) {
  return yield* GitTest.shell({cwd, script: `git rev-parse ${ref}`})
})

const ONE_OF_ONE = {index: 1, count: 1}

describe('Review.mutate', () => {
  test(
    "reads a shard's survivors, untested units and run times",
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const cwd = yield* project([
            'git switch -q -c feature',
            `printf '${ADULT}' > src/adult.ts`,
            `printf "${WEAK_TEST}" > src/adult.test.ts`,
            String.raw`printf 'export const b = 2\n' > src/b.ts`,
            'git add -A',
            'git commit -q -m feature',
          ])
          const main = yield* sha(cwd, 'main')
          const review = yield* Review
          const shard = yield* review.mutate({
            cwd,
            since: main,
            base: main,
            shard: ONE_OF_ONE,
            timings: {},
            timeLimit: 10,
          })
          expect(shard.survivors).toEqual([
            'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`',
          ])
          expect(shard.untested).toEqual([
            'src/b.ts: untested: No test sits beside this unit, so no mutant can be killed. Write `b.test.ts` beside it.',
          ])
          expect(shard.notTested).toEqual([])
          expect(Object.keys(shard.timings)).toEqual(['src/adult.ts'])
          expect(shard.timings['src/adult.ts']).toBeGreaterThan(0)
        }),
      }),
    STRYKER
  )

  test('after a merge of the base branch, mutates only the branch’s own changes since the last Round', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* project([
          'git switch -q -c feature',
          String.raw`printf 'export const own = 1\n' > src/own.ts`,
          'git add -A',
          'git commit -q -m round-1',
          'git switch -q main',
          String.raw`printf 'export const theirs = 1\n' > src/theirs.ts`,
          'git add -A',
          'git commit -q -m theirs',
          'git switch -q feature',
          'git merge -q --no-edit main',
          String.raw`printf 'export const own = 1\nexport const more = 2\n' > src/own.ts`,
          'git commit -q -am round-2',
        ])
        const review = yield* Review
        const lastRound = yield* sha(cwd, 'feature~1^1')
        const base = yield* sha(cwd, 'main')
        const shard = yield* review.mutate({
          cwd,
          since: lastRound,
          base,
          shard: ONE_OF_ONE,
          timings: {},
          timeLimit: 10,
        })
        expect(shard.survivors).toEqual([])
        expect(shard.untested.map(line => line.split(':')[0])).toEqual([
          'src/own.ts',
        ])
      }),
    }))

  test('a run that cannot complete gives the last error line as its reason', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* project([])
        const review = yield* Review
        const missing = 'f'.repeat(40)
        const failed = yield* Effect.flip(
          review.mutate({
            cwd,
            since: missing,
            base: missing,
            shard: ONE_OF_ONE,
            timings: {},
            timeLimit: 10,
          })
        )
        expect(failed).toBeInstanceOf(MutationIncomplete)
        expect(failed.reason).toStartWith(`no merge base with '${missing}'`)
      }),
    }))
})

describe('Review.mutate, on what MutationTesting finds', () => {
  const run = {
    cwd: '/project',
    since: 'a'.repeat(40),
    base: 'a'.repeat(40),
    shard: ONE_OF_ONE,
    timings: {},
    timeLimit: 10,
  }

  test('a survivor line the review cannot show in its fence is a shorter stand-in', async () =>
    EffectTest.run({
      layer: faked({
        'src/a.ts': {
          survivors: [
            {
              line: 2,
              mutator: 'StringLiteral',
              original: '"```"',
              replacement: '""',
            },
          ],
        },
        [`src/${'long/'.repeat(70)}b.ts`]: {
          survivors: [
            {
              line: 3,
              mutator: 'BooleanLiteral',
              original: 'x',
              replacement: 'y',
            },
          ],
        },
      }),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const shard = yield* review.mutate(run)
        expect(shard.survivors).toEqual([
          'src/a.ts:2: survived: StringLiteral: too long to show',
          'a survivor too long to show',
        ])
      }),
    }))

  test('a unit that did not finish leaves the shard incomplete, with the last one as its reason', async () =>
    EffectTest.run({
      layer: faked({
        'src/a.ts': {fails: 'the tests beside src/a.ts fail'},
        'src/b.ts': {fails: 'the tests beside src/b.ts fail'},
        'src/c.ts': {survivors: []},
      }),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const failed = yield* Effect.flip(review.mutate(run))
        expect(failed.reason).toBe('the tests beside src/b.ts fail')
      }),
    }))

  test('a crash inside mutation testing leaves the shard incomplete, so the review still posts', async () =>
    EffectTest.run({
      layer: Review.layerNoDeps.pipe(
        Layer.provide([
          mocks,
          Layer.mock(MutationTesting, {
            run: () => Effect.die(new Error('git diff exited 128')),
          }),
        ])
      ),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const failed = yield* Effect.flip(review.mutate(run))
        expect(failed).toBeInstanceOf(MutationIncomplete)
        expect(failed.reason).toBe(
          'mutation testing crashed: git diff exited 128'
        )
      }),
    }))
})

const SURVIVOR = 'src/b.ts:9: survived: BooleanLiteral: `true` to `false`'
const EARLIER = 'src/b.ts:3: survived: BooleanLiteral: `true` to `false`'
const OTHER = 'src/a.ts:12: survived: BooleanLiteral: `true` to `false`'
const UNTESTED = 'src/c.ts: untested: No test sits beside this unit.'

type Completed = typeof MutationShard.cases.Completed.Type

function completed(lines: Partial<Completed>): MutationShard {
  return MutationShard.cases.Completed.make({
    survivors: [],
    untested: [],
    notTested: [],
    timings: {},
    ...lines,
  })
}

describe('Review.mergeMutation', () => {
  test('joins the shards, each list sorted by file and line', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const merged = yield* review.mergeMutation({
          shards: [
            completed({survivors: [SURVIVOR], untested: [UNTESTED]}),
            completed({survivors: [OTHER, EARLIER]}),
          ],
        })
        expect(merged).toEqual({
          shards: 2,
          survivors: [OTHER, EARLIER, SURVIVOR],
          untested: [UNTESTED],
          notTested: [],
          incomplete: [],
        })
      }),
    }))

  test('names each shard that did not complete, and only when there are several', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const several = yield* review.mergeMutation({
          shards: [
            completed({survivors: [SURVIVOR]}),
            {_tag: 'Incomplete', reason: 'the install failed'},
          ],
        })
        expect(several).toMatchObject({
          survivors: [SURVIVOR],
          incomplete: [{shard: 2, reason: 'the install failed'}],
        })
        const one = yield* review.mergeMutation({
          shards: [{_tag: 'Incomplete', reason: 'the install failed'}],
        })
        expect(one.incomplete).toEqual([{reason: 'the install failed'}])
      }),
    }))

  test('a shard that did not complete keeps the survivors it had found, and the merge counts them', async () =>
    EffectTest.run({
      layer: faked({
        'src/a.ts': {fails: 'src/a.ts ran out of time'},
        'src/b.ts': {
          survivors: [
            {
              line: 9,
              mutator: 'BooleanLiteral',
              original: 'true',
              replacement: 'false',
            },
          ],
        },
      }),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const failed = yield* Effect.flip(
          review.mutate({
            cwd: '/project',
            since: 'a'.repeat(40),
            base: 'a'.repeat(40),
            shard: ONE_OF_ONE,
            timings: {},
            timeLimit: 10,
          })
        )
        const found = {survivors: [SURVIVOR], untested: [], notTested: []}
        expect(failed.found).toEqual(found)
        const merged = yield* review.mergeMutation({
          shards: [{_tag: 'Incomplete', reason: failed.reason, found}],
        })
        expect(merged).toMatchObject({
          survivors: [SURVIVOR],
          incomplete: [{reason: 'src/a.ts ran out of time'}],
        })
      }),
    }))
})

describe('Review mutation timings', () => {
  test('a project with no timings file has no run time for any unit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const review = yield* Review
        const timings = yield* review.mutationTimings({cwd})
        expect(timings).toEqual({})
      }),
    }))

  test('saves the run times of the shards that completed over the earlier ones', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        yield* Files.writeText({path: `${cwd}/src/a.ts`, text: ''})
        const review = yield* Review
        yield* review.saveMutationTimings({
          cwd,
          previous: {'src/a.ts': 100, 'src/b.ts': 200},
          shards: [
            completed({timings: {'src/b.ts': 250}}),
            {_tag: 'Incomplete', reason: 'stopped'},
            completed({timings: {'src/c.ts': 300}}),
          ],
        })
        const timings = yield* review.mutationTimings({cwd})
        expect(timings).toEqual({
          'src/a.ts': 100,
          'src/b.ts': 250,
          'src/c.ts': 300,
        })
      }),
    }))

  test('drops the earlier run time of a unit the project no longer has', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        yield* Files.writeText({path: `${cwd}/src/a.ts`, text: ''})
        const review = yield* Review
        yield* review.saveMutationTimings({
          cwd,
          previous: {'src/a.ts': 100, 'src/gone.ts': 200},
          shards: [completed({timings: {'src/c.ts': 300}})],
        })
        const timings = yield* review.mutationTimings({cwd})
        expect(timings).toEqual({'src/a.ts': 100, 'src/c.ts': 300})
      }),
    }))
})
