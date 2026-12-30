import {Schema} from 'effect'

import {Sha} from '../git/main.ts'
import {MutationTimings, Selection} from '../mutation-testing/main.ts'
import {PositiveInt} from './primitive-schemas.ts'

/** The `operator mutate` lines a run found, in their three frozen formats. */
const MutationLines = {
  survivors: Schema.Array(Schema.String),
  untested: Schema.Array(Schema.String),
  notTested: Schema.Array(Schema.String),
}

/**
 * What one shard of mutation testing found, or why it did not complete, with
 * what it had found by then.
 */
export const MutationShard = Schema.TaggedUnion({
  Completed: {...MutationLines, timings: MutationTimings},
  Incomplete: {
    reason: Schema.String,
    found: Schema.optionalKey(Schema.Struct(MutationLines)),
  },
})
export type MutationShard = typeof MutationShard.Type

/**
 * What mutation testing runs on: the lines changed since `since`, of the files
 * the branch changes since its fork from `base`, dealt into shards by
 * `timings`.
 */
export const MutationRun = Schema.Struct({
  advisory: Schema.optionalKey(Schema.Boolean),
  selection: Selection,
  since: Sha,
  base: Sha,
  timeLimit: PositiveInt,
  install: Schema.String,
  timings: MutationTimings,
})
export type MutationRun = typeof MutationRun.Type

/** What every shard of mutation testing found, for the Mutation Testing Row. */
export const Mutation = Schema.Struct({
  advisory: Schema.optionalKey(Schema.Boolean),
  selection: Schema.optionalKey(Selection),
  shards: PositiveInt,
  ...MutationLines,
  incomplete: Schema.Array(
    Schema.Struct({
      shard: Schema.optionalKey(PositiveInt),
      reason: Schema.String,
    })
  ),
})
export type Mutation = typeof Mutation.Type
