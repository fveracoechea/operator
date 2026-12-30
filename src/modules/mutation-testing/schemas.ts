import {Effect, Schema, SchemaTransformation} from 'effect'

/** The milliseconds each unit's mutation testing took, by unit. */
export const MutationTimings = Schema.Record(
  Schema.String,
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
)
export type MutationTimings = typeof MutationTimings.Type

/** The file `--timings` reads and `--write-timings` writes. */
export const TimingsFile = Schema.Struct({
  version: Schema.Literal(1),
  units: MutationTimings,
})

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
export const Selection = Schema.Literals(['focused', 'broad'])
export type Selection = typeof Selection.Type
export const DEFAULT_SELECTION = 'focused'

/** What a project may change, read from `operator.mutate` in its `package.json`. */
export const MutateSettings = Schema.Struct({
  selection: Selection.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_SELECTION))
  ),
  ignore: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  break: Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100})).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(100))
  ),
  cores: Schema.optionalKey(Count),
})
export type MutateSettings = typeof MutateSettings.Type

/** Shard `index` of `count`, both counted from 1. */
export const Shard = Schema.Struct({index: Count, count: Count})
export type Shard = typeof Shard.Type

/** `i/n`, as `--shard` takes it, with `i` at most `n`. */
export const ShardFromString = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[1-9]\d*\/[1-9]\d*$/u, {
      expected: 'a shard <i>/<n>, such as 1/4',
    })
  ),
  Schema.decodeTo(
    Shard.check(
      Schema.makeFilter(({index, count}) => index <= count, {
        expected: 'a shard <i>/<n> with <i> at most <n>',
      })
    ),
    SchemaTransformation.transform({
      decode: text => {
        const [index = '', count = ''] = text.split('/')
        return {index: Number(index), count: Number(count)}
      },
      encode: ({index, count}) => `${index}/${count}`,
    })
  )
)

/** A mutant no beside test caught, with the source text it replaced. */
export const Survivor = Schema.Struct({
  file: Schema.String,
  line: Schema.Int,
  mutator: Schema.String,
  original: Schema.String,
  replacement: Schema.String,
})
export type Survivor = typeof Survivor.Type

/** A unit whose beside tests ran no test, and the command that shows why. */
export const NotTested = Schema.Struct({
  unit: Schema.String,
  why: Schema.String,
  command: Schema.String,
})
export type NotTested = typeof NotTested.Type

/**
 * What one run found in the units dealt to its shard; a unit in `failures`
 * did not finish, and the others still count.
 */
export const Mutated = Schema.Struct({
  selection: Selection,
  dealt: Schema.Int,
  survivors: Schema.Array(Survivor),
  untested: Schema.Array(Schema.String),
  notTested: Schema.Array(NotTested),
  failures: Schema.Array(Schema.String),
  detected: Schema.Int,
  timings: MutationTimings,
  breakAt: Schema.Finite,
})
export type Mutated = typeof Mutated.Type

const Position = Schema.Struct({line: Schema.Int, column: Schema.Int})

/** A mutant as Stryker scored it, with lines and columns counted from 1. */
export const StrykerMutant = Schema.Struct({
  file: Schema.String,
  start: Position,
  end: Position,
  mutator: Schema.String,
  replacement: Schema.String,
  status: Schema.String,
})
export type StrykerMutant = typeof StrykerMutant.Type

/** What the Stryker child process writes: its mutants, or why it stopped. */
export const StrykerOutcome = Schema.TaggedUnion({
  Ran: {mutants: Schema.Array(StrykerMutant)},
  Failed: {testsFail: Schema.Boolean, message: Schema.String},
})
export type StrykerOutcome = typeof StrykerOutcome.Type

/** What one Stryker child run mutates, how it tests, and where it writes. */
export const ChildRun = Schema.Struct({
  selection: Selection,
  mutate: Schema.Array(Schema.String),
  command: Schema.String,
  workers: Schema.Int,
  ignorePatterns: Schema.Array(Schema.String),
  out: Schema.String,
})
export type ChildRun = typeof ChildRun.Type

/** The child's one argument, as JSON. */
export const ChildRunJson = Schema.fromJsonString(ChildRun)
