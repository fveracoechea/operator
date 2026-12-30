import type {ProjectRoot} from '../project/main.ts'
import type {MutationTestingShape} from './main.ts'
import type {MutationTimings, Selection, Shard, Survivor} from './schemas.ts'
import type {Since, Target} from './targets.ts'
import type {UnitResult} from './units.ts'

import {Effect, Option} from 'effect'

import {EffectOperations} from '../../lib/effect-operations.ts'
import {Files} from '../../lib/files.ts'
import {Project} from '../project/main.ts'
import {MutateSettings} from './schemas.ts'
import {Shards} from './shards.ts'
import {Targets} from './targets.ts'
import {Timings} from './timings.ts'
import {Units} from './units.ts'
import {Workers} from './workers.ts'

/**
 * What to mutate: files named from `cwd`, the lines changed since a ref, or
 * both, dealt into `shard` by `timings`, on at most `cores` Stryker workers.
 */
export interface RunInput {
  readonly root: ProjectRoot
  readonly selection?: Selection
  readonly cwd?: string | undefined
  readonly files?: readonly string[] | undefined
  readonly since?: Since | undefined
  readonly shard?: Shard | undefined
  readonly timings?: MutationTimings | undefined
  readonly timeLimit?: number | undefined
  readonly cores?: number | undefined
}

interface MutatedInput {
  readonly root: string
  readonly dealt: readonly Target[]
  readonly results: readonly UnitResult[]
  readonly breakAt: number
  readonly selection: Selection
}

/** A mutant no beside test caught; a line no test reaches counts too. */
const SURVIVED = new Set(['Survived', 'NoCoverage'])

const DETECTED = new Set(['Killed', 'Timeout'])

const WHOLE = {index: 1, count: 1}

/** The project's own test script, so its flags and environment apply. */
const TEST_SCRIPT = 'bun run test'

/** The runner for a project with no `test` script. */
const BUN_TEST = 'bun test'

interface OriginalInput {
  readonly text: string
  readonly mutant: Mutant
}

/** The source text a mutant replaced, whose end column is exclusive. */
function original(input: OriginalInput) {
  const {text, mutant} = input
  const {start, end} = mutant
  const lines = text.split('\n').slice(start.line - 1, end.line)
  lines[lines.length - 1] = lines.at(-1)?.slice(0, end.column - 1) ?? ''
  lines[0] = lines[0]?.slice(start.column - 1) ?? ''
  return lines.join('\n')
}

type Mutant = Extract<UnitResult, {_tag: 'Mutated'}>['mutants'][number]

function byPlace(a: Mutant, b: Mutant) {
  const files = a.file.localeCompare(b.file)
  if (files !== 0) return files
  return a.start.line === b.start.line
    ? a.start.column - b.start.column
    : a.start.line - b.start.line
}

const mutatedOf = Effect.fnUntraced(function* (input: MutatedInput) {
  const {root, dealt, results, breakAt, selection} = input
  const ran = results.flatMap(result =>
    result._tag === 'Mutated' ? [result] : []
  )
  const mutants = ran.flatMap(result => result.mutants)
  const survived = mutants
    .filter(mutant => SURVIVED.has(mutant.status))
    .toSorted(byPlace)
  const files = [...new Set(survived.map(mutant => mutant.file))]
  const texts = yield* Effect.forEach(
    files,
    file => Files.readText(`${root}/${file}`),
    {concurrency: 'unbounded'}
  )
  const textOf = new Map(
    files.map((file, at) => [
      file,
      Option.getOrElse(texts[at] ?? Option.none(), () => ''),
    ])
  )
  return {
    selection,
    dealt: dealt.length,
    survivors: survived.map((mutant): Survivor => ({
      file: mutant.file,
      line: mutant.start.line,
      mutator: mutant.mutator,
      original: original({text: textOf.get(mutant.file) ?? '', mutant}),
      replacement: mutant.replacement,
    })),
    untested: dealt
      .filter(target => target.tests.length === 0)
      .map(target => target.unit),
    notTested: results.flatMap(result =>
      result._tag === 'NotTested' ? [result.notTested] : []
    ),
    failures: results.flatMap(result =>
      result._tag === 'Failed' ? [result.reason] : []
    ),
    detected: mutants.filter(mutant => DETECTED.has(mutant.status)).length,
    timings: Object.fromEntries(ran.map(result => [result.unit, result.ms])),
    breakAt,
  }
})

export const make = Effect.gen(function* () {
  const project = yield* Project
  const targets = yield* EffectOperations.provide(Targets)

  const runnerOf = Effect.fnUntraced(function* (root: string) {
    const scripts = yield* project.testScripts(root)
    return Option.isSome(scripts) ? TEST_SCRIPT : BUN_TEST
  })

  const run = Effect.fn('MutationTesting.run')(function* (input: RunInput) {
    const {root} = input
    const settings = yield* project.settings({
      root,
      key: 'mutate',
      schema: MutateSettings,
      flags: {cores: input.cores, selection: input.selection},
    })
    const found = yield* targets.find({
      root,
      cwd: input.cwd ?? root,
      files: input.files ?? [],
      since: input.since,
      ignore: settings.ignore,
    })
    const dealt = yield* Shards.targets({
      root,
      targets: found,
      shard: input.shard ?? WHOLE,
      timings: input.timings ?? {},
    })
    const results = yield* Units.run({
      root,
      selection: settings.selection,
      runner: yield* runnerOf(root),
      targets: dealt.filter(target => target.tests.length > 0),
      workers: Workers.count({
        cores: settings.cores,
        available: navigator.hardwareConcurrency,
      }),
      timeLimit: input.timeLimit,
    })
    return yield* mutatedOf({
      root,
      dealt,
      results,
      breakAt: settings.break,
      selection: settings.selection,
    })
  })

  return {run, ...Timings} satisfies MutationTestingShape
})
