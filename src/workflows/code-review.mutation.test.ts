import type {TestUnit} from '../modules/mutation-testing/main.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Layer, Option, Schema} from 'effect'

import {
  adultTest,
  BOTH_EDGES,
  STRYKER,
  WEAK_TEST,
} from '../fixtures/mutation-testing.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Shard, Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

/**
 * A host whose every Reviewer reports no finding, so only mutation testing
 * decides.
 */
const quietHost = Layer.mock(AgentHost, {
  run: run =>
    Schema.decodeEffect(run.report)({findings: []}).pipe(Effect.orDie),
})

function layerOf(testing: Layer.Layer<MutationTesting>) {
  return Layer.mergeAll(
    Workflow.layerMemory,
    Review.layerNoDeps.pipe(
      Layer.provideMerge(ReviewTarget.layer),
      Layer.provideMerge(CommentSicko.layerNoDeps),
      Layer.provide([quietHost, Layer.mock(GitHub, {}), testing])
    ),
    DomainSpecificAgents.layer({
      agents: [CommentSicko.agent, ...Review.agents],
    }),
    BunServices.layer
  ).pipe(Layer.provideMerge(Git.layer))
}

const WEAK_SURVIVOR = {
  line: 2,
  mutator: 'ConditionalExpression',
  original: 'age >= 18',
  replacement: 'true',
}

const WEAK: TestUnit = {survivors: [WEAK_SURVIVOR], killed: 4}

const MUTATED =
  '{"gate": {"commands": ["true"]}, "mutation-testing": true, "mutation-time-limit": 5}'

const ADVISORY =
  '{"gate": {"commands": ["true"]}, "mutation-testing": true, "mutation-enforcement": "advisory"}'

/** Writes `text` to `path` in a shell script, whatever quotes it holds. */
function write(path: string, text: string) {
  return `cat > ${path} <<'EOF'\n${text}EOF`
}

const ADULT = 'export function isAdult(age: number) {\n  return age >= 18\n}\n'

/** One changed file, since a run on an unchanged working tree stops. */
const CHANGE = [write('src/adult.ts', ADULT)]

/**
 * A clone whose base runs `bun test` and sets `settings`, with `script` run in
 * the clone after it.
 */
const clone = Effect.fn('CodeReviewMutationTest.clone')(function* (
  settings: string,
  script: readonly string[],
  setup: readonly string[] = []
) {
  const cwd = yield* GitTest.clone([
    'mkdir -p .github src',
    write('.github/agent-review.json', `${settings}\n`),
    write('package.json', '{"scripts": {"test": "bun test"}}\n'),
    write('stryker.config.json', '{"timeoutMS": 60000}\n'),
    write('.gitignore', 'node_modules\n'),
    write('src/base.ts', 'export const base = 1\n'),
    ...setup,
    'git add -A',
    'git commit -q -m base',
  ])
  yield* GitTest.shell({
    cwd,
    script: ['git switch -q -c feature', ...script].join('\n'),
  })
  return cwd
})

const input = {target: {_tag: 'WorkingTree'}} as const

interface JobInput {
  readonly cwd: string
  readonly shard: Shard
}

/** One run, as one CI job with `--shard k/n` runs it. */
const job = Effect.fn('CodeReviewMutationTest.job')(function* (
  jobInput: JobInput
) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: CodeReview, input})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, jobInput.cwd),
      Effect.provideService(Workflow.Shard, jobInput.shard)
    )
})

const local = Effect.fn('CodeReviewMutationTest.local')(function* (
  cwd: string
) {
  return yield* job({cwd, shard: new Shard({index: 1, count: 1})})
})

/** The draft of a run that stopped awaiting approval. */
const draftOf = Effect.fn('CodeReviewMutationTest.draftOf')(function* (
  result: typeof CodeReview.result.Type
) {
  if (result._tag !== 'AwaitingApproval')
    return yield* Effect.die(new Error('the run stopped'))
  return result.draft
})

/** The Mutation Testing Row and its fold, cut from a draft's body. */
function rowOf(body: string) {
  const start = body.indexOf('🧬 Mutation testing')
  const end = body.indexOf('</details>', start)
  return start === -1 ? '' : body.slice(start, end)
}

/** The unit each listed line of the row names. */
function unitsOf(body: string) {
  return rowOf(body)
    .split('\n')
    .filter(line => /^src\/[^:]+:/u.test(line))
    .map(line => line.slice(0, line.indexOf(':')))
}

describe('CodeReview, mutation testing', () => {
  test.each([
    ['strict', 100, 2, 'REQUEST_CHANGES'],
    ['advisory', 0, 0, 'APPROVE'],
  ] as const)(
    'a test-only edit exposes the same survivor in the Command and %s review',
    async (policy, threshold, code, event) =>
      EffectTest.runLive({
        layer: layerOf(MutationTesting.layer),
        effect: Effect.gen(function* () {
          const cwd = yield* clone(
            `{"gate":{"commands":["true"]},"mutation-testing":true,"mutation-enforcement":"${policy}"}`,
            [write('src/adult.test.ts', WEAK_TEST)],
            [
              write('src/adult.ts', ADULT),
              write('src/adult.test.ts', adultTest(BOTH_EDGES)),
              write(
                'package.json',
                `{"scripts":{"test":"bun test"},"operator":{"mutate":{"break":${threshold}}}}\n`
              ),
            ]
          )
          const ran = yield* Subprocess.run({
            cwd,
            cmd: [
              process.execPath,
              `${PackageRoot.path}/src/cli.ts`,
              'mutate',
              '--since',
              'main',
            ],
          })
          const finding =
            'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'
          expect(ran.exitCode).toBe(code)
          expect(ran.stdout).toContain(finding)
          const draft = yield* draftOf((yield* local(cwd)).result)
          expect(rowOf(draft.body)).toContain(finding)
          expect(draft.event).toBe(event)
        }),
      }),
    STRYKER
  )

  test('advisory survivors stay visible without blocking approval', async () =>
    EffectTest.runLive({
      layer: layerOf(MutationTesting.layerTest({'src/adult.ts': WEAK})),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(ADVISORY, CHANGE)
        const draft = yield* draftOf((yield* local(cwd)).result)
        expect(draft.event).toBe('APPROVE')
        expect(draft.survivors).toBe(1)
        expect(rowOf(draft.body)).toContain('src/adult.ts:2: survived:')
        expect(draft.body).toContain('advisory')
        expect(draft.body).not.toContain('to kill')
      }),
    }))

  test('a project that does not turn it on gets no row and no mutate run', async () =>
    EffectTest.runLive({
      layer: layerOf(MutationTesting.layerTest({'src/adult.ts': WEAK})),
      effect: Effect.gen(function* () {
        const cwd = yield* clone('{"gate": {"commands": ["true"]}}', CHANGE)
        const run = yield* local(cwd)
        const draft = yield* draftOf(run.result)
        expect(draft.event).toBe('APPROVE')
        expect(draft.body).not.toContain('Mutation testing')
        const timings = yield* Files.exists(
          `${cwd}/.operator/mutation-timings.json`
        )
        expect(timings).toBe(false)
      }),
    }))

  test('a survivor is a finding in the same draft, which requests changes', async () =>
    EffectTest.runLive({
      layer: layerOf(MutationTesting.layerTest({'src/adult.ts': WEAK})),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, CHANGE)
        const run = yield* local(cwd)
        const draft = yield* draftOf(run.result)
        expect(draft.event).toBe('REQUEST_CHANGES')
        expect(draft.body).toContain('1 mutation survivor to kill')
        expect(rowOf(draft.body)).toContain(
          'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'
        )
        const cached = yield* Files.readText(
          `${cwd}/.operator/mutation-timings.json`
        )
        expect(Option.getOrElse(cached, () => '')).toContain('"src/adult.ts"')
      }),
    }))

  test('shards deal the units by the cached timings, and the merge joins every shard', async () =>
    EffectTest.runLive({
      layer: layerOf(
        MutationTesting.layerTest({
          'src/slow.ts': {
            fails:
              'the tests beside src/slow.ts fail before any mutant runs. Run `bun test`, and make them pass first.',
          },
          'src/long.ts': {untested: true},
          'src/b.ts': {untested: true},
          'src/c.ts': {untested: true},
        })
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, [
          ...CHANGE,
          'mkdir -p .operator',
          write(
            '.operator/mutation-timings.json',
            '{"version": 1, "units": {"src/slow.ts": 9000, "src/long.ts": 1000, "src/b.ts": 10, "src/c.ts": 10}}\n'
          ),
        ])
        const second = yield* Effect.exit(
          job({cwd, shard: new Shard({index: 2, count: 2})})
        )
        expect(Exit.isFailure(second)).toBe(true)
        const first = yield* job({
          cwd,
          shard: new Shard({index: 1, count: 2}),
        })
        const draft = yield* draftOf(first.result)
        expect(unitsOf(draft.body)).toEqual([
          'src/b.ts',
          'src/c.ts',
          'src/long.ts',
        ])
        expect(draft.body).toContain(
          '⚠️ Mutation testing shard 1 of 2 did not complete: the tests beside src/slow.ts fail'
        )
        expect(draft.event).toBe('COMMENT')
      }),
    }))

  test('a local run and a run in 4 shards pick the same units and mutants', async () =>
    EffectTest.runLive({
      layer: layerOf(
        MutationTesting.layerTest({
          'src/adult.ts': WEAK,
          'src/minor.ts': {
            survivors: [{...WEAK_SURVIVOR, line: 3}],
            killed: 4,
          },
          'src/untested.ts': {untested: true},
        })
      ),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, CHANGE)
        const alone = yield* local(cwd)
        const whole = yield* draftOf(alone.result)
        const jobs = [1, 2, 3, 4].map(index =>
          job({cwd, shard: new Shard({index, count: 4})})
        )
        const last = jobs.pop()
        for (const earlier of jobs) yield* Effect.exit(earlier)
        const sharded = yield* draftOf(
          (yield* last ?? Effect.die(new Error('no job'))).result
        )
        expect(unitsOf(whole.body)).toEqual([
          'src/adult.ts',
          'src/minor.ts',
          'src/untested.ts',
        ])
        expect(rowOf(sharded.body)).toBe(rowOf(whole.body))
      }),
    }))

  test('after the branch merges its base branch, the real module mutates only its own changes', async () =>
    EffectTest.runLive({
      layer: layerOf(MutationTesting.layer),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, [
          write('src/own.ts', 'export const own = 1\n'),
          'git add -A',
          'git commit -q -m own',
        ])
        yield* GitTest.shell({
          cwd: `${cwd}/../origin`,
          script: [
            write('src/theirs.ts', 'export const theirs = 1\n'),
            'git add -A',
            'git commit -q -m theirs',
          ].join('\n'),
        })
        yield* GitTest.shell({
          cwd,
          script: [
            'git fetch -q origin',
            'git merge -q --no-edit origin/main',
            write(
              'src/own.ts',
              'export const own = 1\nexport const more = 2\n'
            ),
          ].join('\n'),
        })
        const run = yield* local(cwd)
        const draft = yield* draftOf(run.result)
        expect(unitsOf(draft.body)).toEqual(['src/own.ts'])
      }),
    }))

  test("a run gets the project's time limit and the branch's changes since its base", async () => {
    const runs: unknown[] = []
    const testing = Layer.mock(MutationTesting, {
      run: run => {
        runs.push(run)
        return Effect.succeed({
          dealt: 0,
          survivors: [],
          untested: [],
          notTested: [],
          failures: [],
          detected: 0,
          timings: {},
          breakAt: 100,
        })
      },
      readTimings: () => Effect.succeed({}),
      writeTimings: () => Effect.void,
    })
    return EffectTest.runLive({
      layer: layerOf(testing),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, [write('src/adult.ts', ADULT)])
        const base = yield* GitTest.shell({cwd, script: 'git rev-parse main'})
        yield* local(cwd)
        expect(runs).toEqual([
          {
            root: cwd,
            since: {ref: base, base, testOnlyUnits: true},
            shard: {index: 1, count: 1},
            timings: {},
            timeLimit: 5,
          },
        ])
      }),
    })
  })

  test('on the real module, a local run and a run in 4 shards list the same units', async () =>
    EffectTest.runLive({
      layer: layerOf(MutationTesting.layer),
      effect: Effect.gen(function* () {
        const cwd = yield* clone(MUTATED, [
          write('src/long.ts', ADULT.repeat(5)),
          write('src/b.ts', ADULT),
          write('src/c.ts', ADULT),
        ])
        const alone = yield* local(cwd)
        const whole = yield* draftOf(alone.result)
        const jobs = [2, 3, 4].map(index =>
          job({cwd, shard: new Shard({index, count: 4})})
        )
        for (const earlier of jobs) yield* Effect.exit(earlier)
        const merged = yield* job({cwd, shard: new Shard({index: 1, count: 4})})
        const sharded = yield* draftOf(merged.result)
        expect(unitsOf(whole.body)).toEqual([
          'src/b.ts',
          'src/c.ts',
          'src/long.ts',
        ])
        expect(rowOf(sharded.body)).toBe(rowOf(whole.body))
      }),
    }))
})
