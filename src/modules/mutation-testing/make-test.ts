import type {MutationTestingShape} from './main.ts'
import type {Mutated, NotTested, Survivor} from './schemas.ts'

import {Effect} from 'effect'

import {DEFAULT_SELECTION} from './schemas.ts'
import {Shards} from './shards.ts'
import {Timings} from './timings.ts'

/** A survivor a fake unit reports, on its line of the unit. */
export interface TestSurvivor {
  readonly line: number
  readonly mutator: string
  readonly original: string
  readonly replacement: string
}

/**
 * What one fake unit gives: its survivors and the mutants its tests killed,
 * no test beside it, beside tests that ran none, or a run that failed.
 */
export type TestUnit =
  | {
      readonly survivors: readonly TestSurvivor[]
      readonly killed?: number
    }
  | {readonly untested: true}
  | {readonly notTested: string}
  | {readonly fails: string}

/** The fake project's units by path, each of them changed in every run. */
export type TestUnits = Readonly<Record<string, TestUnit>>

/** The fake project's units, or the units changed since a run's ref. */
export type TestProject = TestUnits | ((since: string | undefined) => TestUnits)

/** The run time a fake unit reports, so the timings cache names it. */
const FAKE_MS = 1

const WHOLE = {index: 1, count: 1}

function survivorsOf(units: TestUnits) {
  return Object.entries(units).flatMap(([file, unit]) =>
    'survivors' in unit
      ? unit.survivors.map((survivor): Survivor => ({file, ...survivor}))
      : []
  )
}

/**
 * A run with no Stryker: every unit is changed, the shards deal them by the
 * input's timings, else one each, and each unit gives its canned outcome;
 * timings files are real.
 */
export function makeTest(project: TestProject) {
  return Effect.sync(
    () =>
      ({
        run: input =>
          Effect.sync((): Mutated => {
            const units =
              typeof project === 'function'
                ? project(input.since?.ref)
                : project
            const timings = input.timings ?? {}
            const mine = Shards.deal({
              units: Object.keys(units).map(unit => ({
                unit,
                weight: timings[unit] ?? 1,
              })),
              shard: input.shard ?? WHOLE,
            })
            const dealt = Object.keys(units)
              .filter(unit => mine.has(unit))
              .toSorted()
            const picked = Object.fromEntries(
              dealt.map(unit => [unit, units[unit] ?? {untested: true}])
            )
            const entries = Object.entries(picked)
            return {
              selection: input.selection ?? DEFAULT_SELECTION,
              dealt: dealt.length,
              survivors: survivorsOf(picked),
              untested: entries.flatMap(([unit, out]) =>
                'untested' in out ? [unit] : []
              ),
              notTested: entries.flatMap(([unit, out]): NotTested[] =>
                'notTested' in out
                  ? [{unit, why: out.notTested, command: 'bun test'}]
                  : []
              ),
              failures: entries.flatMap(([, out]) =>
                'fails' in out ? [out.fails] : []
              ),
              detected: entries.reduce(
                (sum, [, out]) =>
                  sum + ('killed' in out ? (out.killed ?? 0) : 0),
                0
              ),
              timings: Object.fromEntries(
                entries.flatMap(([unit, out]) =>
                  'survivors' in out ? [[unit, FAKE_MS]] : []
                )
              ),
              breakAt: 100,
            }
          }),
        ...Timings,
      }) satisfies MutationTestingShape
  )
}
