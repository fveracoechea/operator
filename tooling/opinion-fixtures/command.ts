import type {FixtureId} from './smoke-set.ts'

import {Console, Effect, Option} from 'effect'
import {CliError, Command, Flag} from 'effect/cli'

import {RunId, Workflow} from '../../src/modules/workflow/main.ts'
import {markdown} from './judge.ts'
import {OpinionFixtures} from './opinion-fixtures.ts'
import {FIXTURE_IDS} from './smoke-set.ts'

/** The attempts CI gives each fixture, passing on any hit. */
const ATTEMPTS = 2

function invalid(message: string) {
  return Effect.fail(new CliError.ValidationError({message}))
}

function isFixtureId(name: string): name is FixtureId {
  return FIXTURE_IDS.includes(name)
}

/** The names a `--fixtures` list holds, comma separated or repeated. */
function namesOf(lists: readonly string[]) {
  return lists
    .flatMap(list => list.split(','))
    .map(name => name.trim())
    .filter(Boolean)
}

/** The fixtures a list names, every fixture when it names none. */
function fixturesOf(lists: readonly string[]): readonly FixtureId[] {
  const ids = namesOf(lists).filter(name => isFixtureId(name))
  return ids.length === 0 ? FIXTURE_IDS : ids
}

/**
 * `bun run tooling/opinion-fixtures/main.ts`: every fixture with two attempts
 * as CI runs it, or `--samples N` of a `--fixtures` list at the 80% bar.
 */
export const opinionFixtures = Command.make(
  'opinion-fixtures',
  {
    fixtures: Flag.String('fixtures').pipe(
      Flag.withDescription(
        'The fixtures to run, such as architecture:flag, comma separated; every fixture when left out'
      ),
      Flag.atLeast(0)
    ),
    samples: Flag.Int('samples').pipe(
      Flag.withDescription(
        'Runs each listed fixture this many times and fails one that hits under 80% of them'
      ),
      Flag.optional
    ),
    runId: Flag.String('run-id').pipe(
      Flag.withSchema(RunId),
      Flag.withDescription(
        'The id of the run, its folder under .operator/runs'
      ),
      Flag.optional
    ),
  },
  config =>
    Effect.gen(function* () {
      const workflow = yield* Workflow
      const fixtures = fixturesOf(config.fixtures)
      const mode = Option.match(config.samples, {
        onNone: () => ({_tag: 'Attempts', count: ATTEMPTS}) as const,
        onSome: count => ({_tag: 'Samples', count}) as const,
      })
      const run = yield* workflow
        .run({definition: OpinionFixtures, input: {fixtures, mode}})
        .pipe(
          Effect.map(Workflow.finished),
          Effect.provideService(Workflow.RunId, config.runId)
        )
      yield* Console.log(markdown(run.result))
      yield* Console.log(`Run folder: ${run.folder}`)
      if (run.result.passed) return
      const failed = run.result.fixtures.filter(({passed}) => !passed).length
      return yield* new CliError.UserError({
        cause: run.result,
        userMessage: `${failed} of ${run.result.fixtures.length} fixtures failed.`,
      })
    })
).pipe(
  Command.withDescription(
    'Run the opinion fixtures through the Reviewers, and judge each report'
  ),
  Command.validate(config => {
    const names = namesOf(config.fixtures)
    const unknown = names.find(name => !isFixtureId(name))
    if (unknown !== undefined)
      return invalid(
        `${unknown} names no fixture. The fixtures are ${FIXTURE_IDS.join(', ')}.`
      )
    if (Option.isSome(config.samples) && names.length === 0)
      return invalid(
        '--samples measures the fixtures you name, so it needs a --fixtures list.'
      )
    if (config.fixtures.length > 0 && names.length === 0)
      return invalid(
        `--fixtures names no fixture. The fixtures are ${FIXTURE_IDS.join(', ')}.`
      )
    if (Option.isSome(config.samples) && config.samples.value < 1)
      return invalid('--samples takes a count of 1 or more.')
    return Effect.void
  })
)
