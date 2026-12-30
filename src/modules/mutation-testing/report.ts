import type {Mutated, NotTested, Survivor} from './schemas.ts'

import {Console, Effect} from 'effect'

import {SurvivorsFound, UnitsNotRun} from './errors.ts'

const POINTER =
  'To kill a survivor, read the `testing` skill, topic `mutation-testing.md`.'

/** The longest snippet a line shows, so a finding stays one short line. */
const SNIPPET_LIMIT = 60

const SNIPPET_CUT = SNIPPET_LIMIT - '...'.length

interface PluralInput {
  readonly count: number
  readonly noun: string
}

function plural(input: PluralInput) {
  const {count, noun} = input
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** One line of plain ASCII, with any other character as a `\u` escape. */
function snippet(text: string) {
  const ascii = text
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(
      /[^\u0020-\u007E]/gu,
      char => `\\u${char.codePointAt(0)?.toString(16).padStart(4, '0')}`
    )
  return ascii.length > SNIPPET_LIMIT
    ? `${ascii.slice(0, SNIPPET_CUT)}...`
    : ascii
}

function testBeside(unit: string) {
  const name = unit.slice(unit.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot <= 0
    ? `${name}.test`
    : `${name.slice(0, dot)}.test${name.slice(dot)}`
}

/** `file:line: survived: <Mutator>: <original> to <replacement>`. */
function survivorLine(survivor: Survivor) {
  const {file, line, mutator, original, replacement} = survivor
  return `${file}:${line}: survived: ${mutator}: \`${snippet(original)}\` to \`${snippet(replacement)}\``
}

/** `file: untested: ...`, a unit with no test beside it. */
function untestedLine(unit: string) {
  return `${unit}: untested: No test sits beside this unit, so no mutant can be killed. Write \`${testBeside(unit)}\` beside it.`
}

/** `file: not tested: ...`, a unit whose beside tests ran no test. */
function notTestedLine(notTested: NotTested) {
  const {unit, why, command} = notTested
  return `${unit}: not tested: The tests beside this unit ${why}, so no mutant ran. Run \`${command}\` to see why.`
}

function scoreOf(mutated: Mutated) {
  const scored = mutated.detected + mutated.survivors.length
  return scored === 0 ? 100 : (mutated.detected / scored) * 100
}

function listed(mutated: Mutated) {
  return mutated.untested.length + mutated.notTested.length
}

/**
 * Whether a run exits 0: all units complete, nothing listed, and a score at the
 * break or above.
 */
function passes(mutated: Mutated) {
  return (
    mutated.failures.length === 0 &&
    listed(mutated) === 0 &&
    scoreOf(mutated) >= mutated.breakAt
  )
}

/** What `operator mutate` prints on stdout, each line ending in a newline. */
function report(mutated: Mutated) {
  const selection = `selection: ${mutated.selection}`
  if (mutated.dealt === 0) return `mutate: nothing to mutate (${selection}).\n`
  const ran = mutated.dealt - mutated.failures.length
  const units = plural({count: ran, noun: 'unit'})
  const {survivors} = mutated
  if (listed(mutated) === 0 && survivors.length === 0) {
    if (ran === 0) return ''
    const scored = plural({count: mutated.detected, noun: 'mutant'})
    return `mutate: no survivors in ${units} (${scored}; ${selection}).\n`
  }
  const lines = [
    ...mutated.untested.map(unit => untestedLine(unit)),
    ...mutated.notTested.map(unit => notTestedLine(unit)),
    ...survivors.map(survivor => survivorLine(survivor)),
  ]
  const score = scoreOf(mutated).toFixed(1)
  const summary = `mutate: ${plural({count: survivors.length, noun: 'survivor'})} in ${units}, score ${score} (break ${mutated.breakAt}; ${selection}).`
  return `${[...lines, '', summary, POINTER].join('\n')}\n`
}

/**
 * Prints the report on stdout and each unit that did not finish on stderr,
 * then fails with `UnitsNotRun` or `SurvivorsFound`, so the Command exits 4
 * or 2.
 */
const conclude = Effect.fn('MutationTesting.conclude')(function* (
  mutated: Mutated
) {
  const text = report(mutated)
  if (text !== '') yield* Console.log(text.slice(0, -1))
  for (const failure of mutated.failures)
    yield* Console.error(`error: ${failure}`)
  if (mutated.failures.length > 0)
    return yield* new UnitsNotRun({failures: mutated.failures})
  if (!passes(mutated))
    return yield* new SurvivorsFound({count: mutated.survivors.length})
  return undefined
})

/** The Command's output, and the lines the Mutation Testing Row lists. */
export const Report = {
  survivorHelp: POINTER,
  survivorLine,
  untestedLine,
  notTestedLine,
  report,
  passes,
  conclude,
}
