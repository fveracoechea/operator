import type {ProjectRoot} from '../project/main.ts'

import {describe, expect, test} from 'bun:test'
import {Clock, Effect, Option} from 'effect'

import {
  ADULT,
  adultTest,
  BOTH_EDGES,
  consumer,
  mutate,
  STRYKER,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {MutationTesting} from './main.ts'

const {layer} = MutationTesting

const UNITS = ['src/c.ts', 'src/a.ts', 'src/b.ts', 'src/long.ts']

/** Four untested units, `long.ts` five times the lines of the others. */
const fourUnits = Effect.fn('MutationTestingShardTest.fourUnits')(function* () {
  return yield* consumer({
    'src/long.ts': ADULT.repeat(5),
    'src/a.ts': ADULT,
    'src/b.ts': ADULT,
    'src/c.ts': ADULT,
  })
})

interface ShardInput {
  readonly root: ProjectRoot
  readonly spec: readonly [number, number]
  readonly timings?: Readonly<Record<string, number>>
}

/** The untested units one shard lists. */
const shardUnits = Effect.fn('MutationTestingShardTest.shardUnits')(function* (
  input: ShardInput
) {
  const {root, spec, timings} = input
  const [index, count] = spec
  const {stdout} = yield* mutate({
    root,
    files: UNITS,
    shard: {index, count},
    timings,
  })
  return stdout
    .split('\n')
    .filter(line => line.includes(': untested: '))
    .map(line => line.slice(0, line.indexOf(':')))
})

interface SlowTestInput {
  readonly root: string
  readonly unit: string
}

/** A unit whose test sleeps, and logs when it ran to `runs.txt`. */
function slowTest(input: SlowTestInput) {
  return [
    "import {appendFileSync} from 'node:fs'",
    "import {expect, test} from 'bun:test'",
    `import {grade} from './${input.unit}'`,
    'const start = Date.now()',
    'Bun.sleepSync(400)',
    `appendFileSync('${input.root}/runs.txt', \`${input.unit} \${start} \${Date.now()}\\n\`)`,
    "test('grade', () => {",
    "  expect(grade(95)).toBe('a')",
    '})',
    '',
  ].join('\n')
}

const GRADE = [
  'export function grade(score: number) {',
  "  if (score > 90) return 'a'",
  "  if (score > 80) return 'b'",
  "  if (score > 70) return 'c'",
  "  if (score > 60) return 'd'",
  "  return 'f'",
  '}',
  '',
].join('\n')

interface Run {
  readonly unit: string
  readonly from: number
  readonly to: number
}

/** Each test run the log holds, and how many ran at its start. */
const runsOf = Effect.fn('MutationTestingShardTest.runsOf')(function* (
  root: string
) {
  const text = yield* Files.readText(`${root}/runs.txt`)
  const runs = Option.getOrElse(text, () => '')
    .split('\n')
    .filter(Boolean)
    .map((line): Run => {
      const [unit = '', from = '0', to = '0'] = line.split(' ')
      return {unit, from: Number(from), to: Number(to)}
    })
  const atOnce = runs.map(run =>
    runs.filter(other => other.from <= run.from && run.from < other.to)
  )
  return {runs, atOnce}
})

describe('MutationTesting.run, split into shards', () => {
  test('a shard holds the units dealt to it by the lines each mutates, the heaviest first', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* fourUnits()
        const shards = yield* Effect.forEach(
          [
            [1, 2],
            [2, 2],
            [1, 3],
            [2, 3],
            [3, 3],
            [1, 1],
          ] as const,
          spec => shardUnits({root, spec}),
          {concurrency: 'unbounded'}
        )
        expect(shards).toEqual([
          ['src/long.ts'],
          ['src/a.ts', 'src/b.ts', 'src/c.ts'],
          ['src/long.ts'],
          ['src/a.ts', 'src/c.ts'],
          ['src/b.ts'],
          ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/long.ts'],
        ])
      }),
    }))

  test('timings deal the slowest unit first, each to the shard with the least time so far', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* fourUnits()
        const timings = {
          'src/a.ts': 9000,
          'src/b.ts': 10,
          'src/c.ts': 10,
          'src/long.ts': 1000,
        }
        const shards = yield* Effect.forEach(
          [1, 2],
          index => shardUnits({root, spec: [index, 2], timings}),
          {concurrency: 'unbounded'}
        )
        expect(shards).toEqual([
          ['src/a.ts'],
          ['src/b.ts', 'src/c.ts', 'src/long.ts'],
        ])
      }),
    }))

  test('a unit with no run time weighs its lines at the timed units’ time per line', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* fourUnits()
        const timings = {'src/a.ts': 60_000, 'src/b.ts': 10}
        const shards = yield* Effect.forEach(
          [1, 2],
          index => shardUnits({root, spec: [index, 2], timings}),
          {concurrency: 'unbounded'}
        )
        expect(shards).toEqual([
          ['src/long.ts'],
          ['src/a.ts', 'src/b.ts', 'src/c.ts'],
        ])
      }),
    }))

  test('a shard with no unit has nothing to mutate, and passes', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const {mutated, stdout} = yield* mutate({
          root,
          files: ['src/adult.ts'],
          shard: {index: 2, count: 2},
        })
        expect(stdout).toBe('mutate: nothing to mutate (selection: focused).\n')
        expect(MutationTesting.passes(mutated)).toBe(true)
      }),
    }))
})

describe('MutationTesting timings', () => {
  test(
    'a run times each unit it mutated, which a file keeps for the next run',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
            'src/b.ts': ADULT,
          })
          const {mutated} = yield* mutate({
            root,
            files: ['src/adult.ts', 'src/b.ts'],
          })
          expect(Object.keys(mutated.timings)).toEqual(['src/adult.ts'])
          expect(mutated.timings['src/adult.ts']).toBeGreaterThan(0)
          const testing = yield* MutationTesting
          const path = `${root}/out/timings.json`
          yield* testing.writeTimings({path, timings: mutated.timings})
          const read = yield* testing.readTimings({path})
          expect(read).toEqual(mutated.timings)
          const text = yield* Files.readText(path)
          expect(Option.getOrElse(text, () => '')).toStartWith(
            '{\n  "version": 1,\n  "units": {\n    "src/adult.ts": '
          )
        }),
      }),
    STRYKER
  )

  test('a timings file that is missing or does not decode holds no time', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        yield* Files.writeText({
          path: `${root}/bad.json`,
          text: '{"version": 2}',
        })
        const testing = yield* MutationTesting
        const read = yield* Effect.forEach(
          ['missing.json', 'bad.json'],
          name => testing.readTimings({path: `${root}/${name}`}),
          {concurrency: 'unbounded'}
        )
        expect(read).toEqual([{}, {}])
      }),
    }))
})

describe('MutationTesting.run, the worker pool', () => {
  test(
    'Stryker runs at most 4 test workers at once',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({'src/grade.ts': GRADE})
          yield* Files.writeText({
            path: `${root}/src/grade.test.ts`,
            text: slowTest({root, unit: 'grade'}),
          })
          yield* mutate({root, files: ['src/grade.ts']})
          const {runs, atOnce} = yield* runsOf(root)
          expect(runs.length).toBeGreaterThan(8)
          expect(Math.max(...atOnce.map(at => at.length))).toBeLessThanOrEqual(
            4
          )
        }),
      }),
    STRYKER
  )

  test(
    'units run at once, and the workers of all of them add up to operator.mutate.cores',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'package.json':
              '{"scripts": {"test": "bun test"}, "operator": {"mutate": {"cores": 2}}}',
            'src/grade.ts': GRADE,
            'src/mark.ts': GRADE,
          })
          yield* Effect.forEach(
            ['grade', 'mark'],
            unit =>
              Files.writeText({
                path: `${root}/src/${unit}.test.ts`,
                text: slowTest({root, unit}),
              }),
            {discard: true, concurrency: 'unbounded'}
          )
          yield* mutate({root, files: ['src/grade.ts', 'src/mark.ts']})
          const {atOnce} = yield* runsOf(root)
          expect(Math.max(...atOnce.map(at => at.length))).toBeLessThanOrEqual(
            2
          )
          const together = atOnce.some(
            at => new Set(at.map(run => run.unit)).size === 2
          )
          expect(together).toBe(true)
        }),
      }),
    STRYKER
  )
})

describe('MutationTesting.run, the time limit', () => {
  test(
    'stops the unit running at it, and starts no other',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
            'src/later.ts': ADULT.replace('isAdult', 'isLater'),
            'src/later.test.ts': adultTest(BOTH_EDGES)
              .replaceAll('isAdult', 'isLater')
              .replace("'./adult'", "'./later'"),
          })
          const started = yield* Clock.currentTimeMillis
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts', 'src/later.ts'],
            timeLimit: 0.005,
            cores: 1,
          })
          const ended = yield* Clock.currentTimeMillis
          expect(ended - started).toBeLessThan(10_000)
          expect(mutated.failures).toEqual([
            'the time limit of 0.005 minutes stopped the run in src/adult.ts.',
            'the time limit of 0.005 minutes ran out before src/later.ts ran.',
          ])
          expect(stdout).toBe('')
        }),
      }),
    STRYKER
  )

  test('stops beside tests that hang before any mutant runs', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json': '{"operator":{"mutate":{"break":0}}}',
          'src/adult.test.ts': [
            "import {test} from 'bun:test'",
            "test('hangs', () => new Promise(() => {}), 60_000)",
            '',
          ].join('\n'),
        })
        const started = yield* Clock.currentTimeMillis
        const {mutated} = yield* mutate({
          root,
          files: ['src/adult.ts'],
          timeLimit: 0.005,
        })
        const ended = yield* Clock.currentTimeMillis
        expect(ended - started).toBeLessThan(3000)
        expect(MutationTesting.passes(mutated)).toBe(false)
        expect(mutated.failures).toEqual([
          'the time limit of 0.005 minutes stopped the run in src/adult.ts.',
        ])
      }),
    }))
})
