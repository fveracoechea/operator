import {Effect, Option, Schema} from 'effect'
import {Argument, CliError, Command, Flag} from 'effect/cli'

import {Files} from '../lib/files.ts'
import {
  MutationTesting,
  ShardFromString,
} from '../modules/mutation-testing/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'

const Positive = Schema.Finite.check(Schema.isGreaterThan(0))

const Cores = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

const flags = {
  files: Argument.String('files').pipe(
    Argument.withDescription(
      'Source files to mutate. A test file stands for the unit beside it'
    ),
    Argument.variadic()
  ),
  since: Flag.String('since').pipe(
    Flag.withDescription(
      'A git ref. Mutate the lines changed between its merge base and the working tree'
    ),
    Flag.optional
  ),
  base: Flag.String('base').pipe(
    Flag.withDescription(
      "With --since, the branch's base branch. Only the files the branch changes since its merge base with it count, and a merge of it after --since adds nothing"
    ),
    Flag.optional
  ),
  changedOnly: Flag.Boolean('changed-only').pipe(
    Flag.withDescription(
      'With --since, mutate only the changed lines: a changed test does not add its unit'
    ),
    Flag.withDefault(false)
  ),
  project: Flag.String('project').pipe(
    Flag.withDescription('The project root, holding package.json'),
    Flag.withDefault('.')
  ),
  shard: Flag.String('shard').pipe(
    Flag.withSchema(ShardFromString),
    Flag.withDescription(
      'Mutate only shard <i> of <n>. The units are split by the lines each mutates, the same way in every shard'
    ),
    Flag.optional
  ),
  timeLimit: Flag.Finite('time-limit').pipe(
    Flag.withSchema(Positive),
    Flag.withDescription(
      'The minutes a run may take. The units running at the limit stop, and no unit starts after it'
    ),
    Flag.optional
  ),
  timings: Flag.String('timings').pipe(
    Flag.withDescription(
      'A file of the run time each unit took before. --shard splits the units by it, and by lines for a unit it does not name'
    ),
    Flag.optional
  ),
  writeTimings: Flag.String('write-timings').pipe(
    Flag.withDescription(
      'Write the run time of each unit this run mutated here'
    ),
    Flag.optional
  ),
  cores: Flag.Int('cores').pipe(
    Flag.withSchema(Cores),
    Flag.withDescription(
      'The Stryker workers all running units share. Default: operator.mutate.cores, else 4, never above the available cores'
    ),
    Flag.optional
  ),
}

interface UsageInput {
  readonly files: readonly string[]
  readonly since: Option.Option<string>
  readonly base: Option.Option<string>
  readonly changedOnly: boolean
}

function invalid(message: string) {
  return Effect.fail(new CliError.ValidationError({message}))
}

/** Fails on a flag that needs `--since`, or on nothing to mutate at all. */
function usage(input: UsageInput) {
  const {files, since, base, changedOnly} = input
  if (Option.isSome(since)) return Effect.void
  if (files.length === 0)
    return invalid(
      'name a file to mutate, or --since <ref>. operator mutate never mutates the whole project.'
    )
  if (Option.isSome(base))
    return invalid('--base needs --since <ref>, whose lines it narrows.')
  if (changedOnly)
    return invalid('--changed-only needs --since <ref>, the lines it keeps.')
  return Effect.void
}

function fromCwd(path: Option.Option<string>) {
  return path.pipe(
    Option.map(file => Files.resolve({root: process.cwd(), path: file}))
  )
}

/** `operator mutate`: the mutants the beside tests of each unit let through. */
export const mutate = Command.make('mutate', flags, config =>
  Effect.gen(function* () {
    const testing = yield* MutationTesting
    const cwd = process.cwd()
    const root = ProjectRoot.make(
      Files.resolve({root: cwd, path: config.project})
    )
    const timings = yield* fromCwd(config.timings).pipe(
      Option.match({
        onNone: () => Effect.succeed({}),
        onSome: path => testing.readTimings({path}),
      })
    )
    const mutated = yield* testing.run({
      root,
      cwd,
      files: config.files,
      since: config.since.pipe(
        Option.map(ref => ({
          ref,
          base: Option.getOrUndefined(config.base),
          testEdits: config.changedOnly
            ? ('ignore' as const)
            : ('whole-unit' as const),
        })),
        Option.getOrUndefined
      ),
      shard: Option.getOrUndefined(config.shard),
      timings,
      timeLimit: Option.getOrUndefined(config.timeLimit),
      cores: Option.getOrUndefined(config.cores),
    })
    const writeTo = fromCwd(config.writeTimings)
    const concluded = yield* Effect.exit(MutationTesting.conclude(mutated))
    if (Option.isSome(writeTo))
      yield* testing.writeTimings({
        path: writeTo.value,
        timings: mutated.timings,
      })
    yield* concluded
  })
).pipe(
  Command.withDescription(
    'Mutate the named units or the lines changed since a ref, and list each mutant their beside tests miss'
  ),
  Command.validate(config => usage(config))
)
