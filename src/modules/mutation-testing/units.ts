import type {NotTested, Selection, StrykerMutant} from './schemas.ts'
import type {Target} from './targets.ts'

import {Clock, Duration, Effect, Option} from 'effect'
import {escape, minimatch} from 'minimatch'

import {Skipped} from './skipped.ts'
import {Stryker} from './stryker.ts'

/** The units to run, the project's test runner and the workers they share. */
export interface UnitsInput {
  readonly selection: Selection
  readonly root: string
  readonly runner: string
  readonly targets: readonly Target[]
  readonly workers: number
  readonly timeLimit?: number | undefined
}

/**
 * What one unit gave: its mutants and run time, why its tests ran none, or why
 * it could not run.
 */
export type UnitResult =
  | {
      readonly _tag: 'Mutated'
      readonly unit: string
      readonly mutants: readonly StrykerMutant[]
      readonly ms: number
    }
  | {readonly _tag: 'NotTested'; readonly notTested: NotTested}
  | {readonly _tag: 'Failed'; readonly reason: string}

/** When a run stops, and the minutes it was given, for the message. */
interface Limit {
  readonly deadline: number
  readonly minutes: number
}

interface UnitInput {
  readonly selection: Selection
  readonly root: string
  readonly runner: string
  readonly target: Target
  readonly workers: number
  readonly limit: Limit | undefined
}

interface LeftInput {
  readonly limit: Limit | undefined
  readonly now: number
}

interface PluralInput {
  readonly count: number
  readonly noun: string
}

function plural(input: PluralInput) {
  const {count, noun} = input
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

interface TestCommandInput {
  readonly runner: string
  readonly tests: readonly string[]
}

/** `--bail` ends a mutant's run at its first failing test. */
function testCommand(input: TestCommandInput) {
  const {runner, tests} = input
  const quoted = tests.map(test => `'${test.replaceAll("'", `'\\''`)}'`)
  return [runner, '--bail', ...quoted].join(' ')
}

/**
 * Stryker reads each entry as a minimatch glob, and turns a backslash into a
 * slash first, so only a bracket escape survives, and a brace with a comma in
 * it expands before any escape applies, so such a path has no glob.
 */
function unitGlob(unit: string) {
  const glob = escape(unit, {windowsPathsNoEscape: true, magicalBraces: true})
  return minimatch(unit, glob) ? Option.some(glob) : Option.none()
}

interface MutatePatternsInput {
  readonly glob: string
  readonly target: Target
}

function mutatePatterns(input: MutatePatternsInput) {
  const {glob, target} = input
  return target.lines === undefined
    ? [glob]
    : target.lines.map(({start, end}) => `${glob}:${start}-${end}`)
}

function failed(reason: string): UnitResult {
  return {_tag: 'Failed', reason}
}

interface StoppedInput {
  readonly limit: Limit
  readonly target: Target
}

function stopped(input: StoppedInput) {
  const {limit, target} = input
  return failed(
    `the time limit of ${plural({count: limit.minutes, noun: 'minute'})} stopped the run in ${target.unit}.`
  )
}

/** The time left before the limit, or none with no limit. */
function left(input: LeftInput) {
  const {limit, now} = input
  return limit === undefined
    ? undefined
    : Duration.millis(Math.max(limit.deadline - now, 1))
}

/** The mutants of one unit, why its tests ran none, or why it has none. */
const runUnit = Effect.fnUntraced(function* (input: UnitInput) {
  const {root, runner, target, workers, limit} = input
  const started = yield* Clock.currentTimeMillis
  if (limit !== undefined && started >= limit.deadline)
    return failed(
      `the time limit of ${plural({count: limit.minutes, noun: 'minute'})} ran out before ${target.unit} ran.`
    )
  const glob = unitGlob(target.unit)
  if (Option.isNone(glob))
    return failed(
      `Stryker cannot match the path ${target.unit} as a glob. Rename it, or add it to \`ignore\`.`
    )
  const command = testCommand({runner, tests: target.tests})
  const why = yield* Skipped.ranNoTest({
    root,
    command,
    timeout: left({limit, now: started}),
  })
  if (Option.isSome(why))
    return {
      _tag: 'NotTested',
      notTested: {unit: target.unit, why: why.value, command},
    } satisfies UnitResult
  const now = yield* Clock.currentTimeMillis
  if (limit !== undefined && now >= limit.deadline)
    return stopped({limit, target})
  const result = yield* Stryker.run({
    root,
    selection: input.selection,
    mutate: mutatePatterns({glob: glob.value, target}),
    command,
    workers,
    timeout: left({limit, now}),
  })
  if (result._tag === 'Ran') {
    const ended = yield* Clock.currentTimeMillis
    return {
      _tag: 'Mutated',
      unit: target.unit,
      mutants: result.mutants,
      ms: ended - started,
    } satisfies UnitResult
  }
  if (result._tag === 'TimedOut' && limit !== undefined)
    return stopped({limit, target})
  if (result._tag === 'Failed' && result.testsFail)
    return failed(
      `the tests beside ${target.unit} fail before any mutant runs. Run \`${command}\`, and make them pass first.`
    )
  const message = result._tag === 'Failed' ? result.message : 'it timed out'
  return failed(`Stryker could not run on ${target.unit}: ${message}`)
})

/**
 * One Stryker run per unit, so each unit answers to its own beside tests, and
 * as many units at once as the workers allow, so their Stryker workers add up
 * to at most `workers`; past the time limit, no unit starts, and a unit that
 * cannot run does not stop the others.
 */
export const Units = {
  run: Effect.fn('MutationTesting.units')(function* (input: UnitsInput) {
    const {root, runner, targets, workers, timeLimit} = input
    const now = yield* Clock.currentTimeMillis
    const limit =
      timeLimit === undefined
        ? undefined
        : {deadline: now + timeLimit * 60_000, minutes: timeLimit}
    const slots = Math.max(1, Math.min(workers, targets.length))
    const each = Math.max(1, Math.floor(workers / slots))
    return yield* Effect.forEach(
      targets,
      target =>
        runUnit({
          root,
          runner,
          target,
          workers: each,
          limit,
          selection: input.selection,
        }),
      {concurrency: slots}
    )
  }),
}
