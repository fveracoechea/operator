import type {MutationTimings, Shard} from './schemas.ts'
import type {Target} from './targets.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'

/** A unit and the run time it is expected to take, in any one unit. */
export interface Weighed {
  readonly unit: string
  readonly weight: number
}

export interface DealInput {
  readonly units: readonly Weighed[]
  readonly shard: Shard
}

export interface ShardTargetsInput {
  readonly root: string
  readonly targets: readonly Target[]
  readonly shard: Shard
  readonly timings: MutationTimings
}

interface LinesInput {
  readonly root: string
  readonly target: Target
}

/** The lines a run mutates in a unit, which its run time grows with. */
const lineCount = Effect.fnUntraced(function* (input: LinesInput) {
  const {root, target} = input
  if (target.lines !== undefined)
    return target.lines.reduce((sum, {start, end}) => sum + end - start + 1, 0)
  const text = yield* Files.readText(`${root}/${target.unit}`)
  return Option.getOrElse(text, () => '').split('\n').length
})

/**
 * The units of one shard: each unit, heaviest first, goes to the shard with
 * the least weight so far, so every shard computes the same split, in path
 * order.
 */
function deal(input: DealInput) {
  const {units, shard} = input
  const heaviest = units.toSorted((a, b) =>
    a.weight === b.weight ? a.unit.localeCompare(b.unit) : b.weight - a.weight
  )
  const loads = Array.from({length: shard.count}, () => 0)
  const mine: string[] = []
  for (const {unit, weight} of heaviest) {
    const lightest = loads.indexOf(Math.min(...loads))
    loads[lightest] = (loads[lightest] ?? 0) + weight
    if (lightest === shard.index - 1) mine.push(unit)
  }
  return new Set(mine)
}

/**
 * Each unit's expected run time: its earlier time, or else its lines at the
 * timed units' time per line, so lines and milliseconds never mix; with no
 * timed unit, the lines alone.
 */
const weigh = Effect.fnUntraced(function* (input: ShardTargetsInput) {
  const {root, targets, timings} = input
  const lines = yield* Effect.forEach(
    targets,
    target => lineCount({root, target}),
    {concurrency: 'unbounded'}
  )
  const timed = targets.flatMap((target, at) => {
    const ms = timings[target.unit]
    return ms === undefined ? [] : [{ms, lines: lines[at] ?? 0}]
  })
  const timedLines = timed.reduce((sum, unit) => sum + unit.lines, 0)
  const perLine =
    timedLines === 0
      ? 1
      : timed.reduce((sum, unit) => sum + unit.ms, 0) / timedLines
  return targets.map((target, at): Weighed => ({
    unit: target.unit,
    weight: timings[target.unit] ?? (lines[at] ?? 0) * perLine,
  }))
})

/** Shards a run's units by their earlier run times, or by their lines. */
export const Shards = {
  deal,
  targets: Effect.fnUntraced(function* (input: ShardTargetsInput) {
    const {targets, shard} = input
    if (shard.count === 1) return targets
    const units = yield* weigh(input)
    const mine = deal({units, shard})
    return targets.filter(target => mine.has(target.unit))
  }),
}
