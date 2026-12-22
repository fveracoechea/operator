import type {Duration} from 'effect'

import {Effect, Option} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'

/** The beside tests' command, run in the project, stopped after `timeout`. */
export interface RanNoTestInput {
  readonly root: string
  readonly command: string
  readonly timeout?: Duration.Duration | undefined
}

/** A line of Bun's test summary, such as ` 3 skip`. */
const SUMMARY = /^\s*(\d+) (pass|fail|skip|todo)$/gmu

const NAMES = {skip: 'skipped', todo: 'todo'} as const

function counts(output: string) {
  return new Map(
    Array.from(output.matchAll(SUMMARY), ([, count, kind]) => [
      kind,
      Number(count),
    ])
  )
}

function why(output: string) {
  const found = counts(output)
  if (found.get('pass') !== 0 || found.get('fail') !== 0) return Option.none()
  const left = (['skip', 'todo'] as const)
    .filter(kind => (found.get(kind) ?? 0) > 0)
    .map(kind => `${found.get(kind)} ${NAMES[kind]}`)
  return Option.some(
    left.length > 0 ? `ran no test (${left.join(', ')})` : 'ran no test'
  )
}

/**
 * Why the beside tests ran no test, since Bun exits 0 when every suite skips;
 * none when one ran, the run failed or hit its timeout, or its output is not
 * Bun's.
 */
export const Skipped = {
  ranNoTest: Effect.fn('MutationTesting.ranNoTest')(function* (
    input: RanNoTestInput
  ) {
    const {root, command, timeout} = input
    const run = Subprocess.run({cmd: ['sh', '-c', command], cwd: root})
    const result = yield* timeout === undefined
      ? Effect.asSome(run)
      : Effect.timeoutOption(run, timeout)
    return Option.flatMap(result, ({exitCode, stdout, stderr}) =>
      exitCode === 0 ? why(`${stdout}\n${stderr}`) : Option.none()
    )
  }),
}
