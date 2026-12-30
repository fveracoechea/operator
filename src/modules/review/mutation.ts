import type {Sha} from '../git/main.ts'
import type {
  FileNotMutable,
  Mutated,
  NoMergeBase,
  Selection,
  Survivor,
} from '../mutation-testing/main.ts'
import type {InvalidSettings} from '../project/main.ts'
import type {
  Mutation,
  MutationRun,
  MutationTimings,
  Settings,
} from './schemas.ts'

import {Effect} from 'effect'

import {Files} from '../../lib/files.ts'
import {DEFAULT_SELECTION, MutationTesting} from '../mutation-testing/main.ts'
import {ProjectRoot} from '../project/main.ts'
import {MutationIncomplete} from './errors.ts'
import {MutationShard} from './schemas.ts'

/** A shard of mutation testing that completed. */
export type CompletedShard = typeof MutationShard.cases.Completed.Type

export interface MutateInput {
  readonly cwd: string
  readonly since: string
  readonly base: string
  readonly shard: {readonly index: number; readonly count: number}
  readonly timings: MutationTimings
  readonly timeLimit: number
  readonly selection?: Selection
}

export interface MutationRunInput {
  readonly settings: Settings
  readonly since: Sha
  readonly base: Sha
  readonly timings: MutationTimings
}

/** The minutes a run may take when `mutation-time-limit` is unset, as in CI. */
const TIME_LIMIT = 20

/** The install when `mutation-install` is unset, as in CI. */
const INSTALL = 'bun install --frozen-lockfile'

/** What mutation testing runs on, with the project's time limit. */
export function mutationRun(input: MutationRunInput): MutationRun {
  const {settings, ...run} = input
  return {
    ...run,
    selection: settings['mutation-selection'] ?? DEFAULT_SELECTION,
    ...(settings['mutation-enforcement'] === 'advisory'
      ? {advisory: true}
      : {}),
    timeLimit: settings['mutation-time-limit'] ?? TIME_LIMIT,
    install: settings['mutation-install'] ?? INSTALL,
  }
}

export interface MergeMutationInput {
  readonly shards: readonly MutationShard[]
}

export interface MutationTimingsInput {
  readonly cwd: string
}

export interface SaveMutationTimingsInput {
  readonly cwd: string
  readonly previous: MutationTimings
  readonly shards: readonly MutationShard[]
}

/** Where a project caches its units' run times for the next run's shards. */
export const MUTATION_TIMINGS_FILE = '.operator/mutation-timings.json'

const PLACE = /^(?<file>[^:]*):(?<line>\d+):/u

/**
 * The longest line the review shows, since a shard runs the pull request's
 * code.
 */
const LINE_LIMIT = 300

interface StandIn {
  readonly line: string
  readonly standIn: string
}

/**
 * A line too long for the review, or one that would close its fence, still
 * counts.
 */
function shown(input: StandIn) {
  const {line, standIn} = input
  return line.length <= LINE_LIMIT && !line.includes('```') ? line : standIn
}

function survivorLine(survivor: Survivor) {
  const short = `${survivor.file}:${survivor.line}: survived: ${survivor.mutator}: too long to show`
  return shown({
    line: MutationTesting.survivorLine(survivor),
    standIn: shown({line: short, standIn: 'a survivor too long to show'}),
  })
}

/**
 * The shard's lines, or the last unit that did not finish as its reason, with
 * the lines of the units that did finish, so a survivor found before a time
 * limit still requests changes.
 */
function shardOf(mutated: Mutated) {
  const found = {
    survivors: mutated.survivors.map(survivor => survivorLine(survivor)),
    untested: mutated.untested.map(unit =>
      shown({
        line: MutationTesting.untestedLine(unit),
        standIn: 'a unit with no test beside it, too long to show',
      })
    ),
    notTested: mutated.notTested.map(unit =>
      shown({
        line: MutationTesting.notTestedLine(unit),
        standIn: 'a unit whose tests ran no test, too long to show',
      })
    ),
  }
  const failed = mutated.failures.at(-1)
  if (failed !== undefined)
    return Effect.fail(
      new MutationIncomplete({reason: failed.slice(0, LINE_LIMIT), found})
    )
  return Effect.succeed(
    MutationShard.cases.Completed.make({...found, timings: mutated.timings})
  )
}

/** The errors of a run that leave a shard incomplete, each one named. */
type RunError = InvalidSettings | FileNotMutable | NoMergeBase

function crashOf(defect: unknown) {
  const message = defect instanceof Error ? defect.message : String(defect)
  return `mutation testing crashed: ${message}`
}

/**
 * Runs one shard of mutation testing on the lines changed since `since`, of
 * the files the branch changes since its fork from `base`, or the whole unit
 * when just its beside test changed; the units are dealt by `timings`.
 */
const mutate = Effect.fn('Review.mutate')(function* (input: MutateInput) {
  const testing = yield* MutationTesting
  const {cwd, since, base, shard, timings, timeLimit} = input
  const mutated = yield* testing
    .run({
      root: ProjectRoot.make(cwd),
      selection: input.selection ?? DEFAULT_SELECTION,
      since: {ref: since, base, testEdits: 'unchanged-unit'},
      shard,
      timings,
      timeLimit,
    })
    .pipe(
      Effect.mapError(
        (error: RunError) =>
          new MutationIncomplete({reason: error.message.slice(0, LINE_LIMIT)})
      ),
      Effect.catchDefect(defect =>
        Effect.fail(
          new MutationIncomplete({
            reason: crashOf(defect).slice(0, LINE_LIMIT),
          })
        )
      )
    )
  return yield* shardOf(mutated)
})

/**
 * One shard as its Step records it: a shard that stopped early is marked
 * incomplete with what it had found, so a later CI job still reports its
 * survivors, and one that could not run fails, so no record keeps it from
 * running again.
 */
const mutateShard = Effect.fn('Review.mutateShard')(function* (
  input: MutateInput
) {
  return yield* mutate(input).pipe(
    Effect.catchIf(
      error => error.found !== undefined,
      ({reason, found}) =>
        Effect.succeed(
          MutationShard.cases.Incomplete.make({
            reason,
            ...(found === undefined ? {} : {found}),
          })
        )
    )
  )
})

/** By file, then by line, so a run in one shard and in four read the same. */
function byPlace(a: string, b: string) {
  const at = PLACE.exec(a)?.groups
  const bt = PLACE.exec(b)?.groups
  const files = (at?.file ?? a).localeCompare(bt?.file ?? b)
  if (files !== 0) return files
  return Number(at?.line ?? 0) - Number(bt?.line ?? 0)
}

/**
 * Joins the shards into one result, naming each shard that did not complete
 * and keeping what it had found.
 */
export function mergeMutation(input: MergeMutationInput): Mutation {
  const {shards} = input
  const done = shards.flatMap(shard => {
    if (shard._tag === 'Completed') return [shard]
    return shard.found === undefined ? [] : [shard.found]
  })
  return {
    shards: shards.length,
    survivors: done.flatMap(({survivors}) => survivors).toSorted(byPlace),
    untested: done.flatMap(({untested}) => untested).toSorted(byPlace),
    notTested: done.flatMap(({notTested}) => notTested).toSorted(byPlace),
    incomplete: shards.flatMap((shard, at) =>
      shard._tag === 'Incomplete'
        ? [
            shards.length === 1
              ? {reason: shard.reason}
              : {shard: at + 1, reason: shard.reason},
          ]
        : []
    ),
  }
}

/** The run times a project cached, or none when it has no cache. */
const mutationTimings = Effect.fn('Review.mutationTimings')(function* (
  input: MutationTimingsInput
) {
  const testing = yield* MutationTesting
  return yield* testing.readTimings({
    path: `${input.cwd}/${MUTATION_TIMINGS_FILE}`,
  })
})

/**
 * Caches the run times of the shards that completed over the earlier ones,
 * less each earlier unit the project no longer has.
 */
const saveMutationTimings = Effect.fn('Review.saveMutationTimings')(function* (
  input: SaveMutationTimingsInput
) {
  const testing = yield* MutationTesting
  const {cwd, previous, shards} = input
  const ran = shards.flatMap(shard =>
    shard._tag === 'Completed' ? [shard.timings] : []
  )
  const earlier = Object.entries(previous)
  const present = yield* Effect.forEach(
    earlier,
    ([unit]) => Files.exists(`${cwd}/${unit}`),
    {concurrency: 'unbounded'}
  )
  const units: Record<string, number> = Object.fromEntries(
    earlier.filter((_, at) => present[at])
  )
  for (const timings of ran) Object.assign(units, timings)
  yield* testing.writeTimings({
    path: `${cwd}/${MUTATION_TIMINGS_FILE}`,
    timings: units,
  })
})

/** Mutation testing's Steps, each on `MutationTesting` in-process. */
export const Mutating = {
  mutate,
  mutateShard,
  mutationTimings,
  saveMutationTimings,
}
