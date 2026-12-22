import {Schema} from 'effect'

import {Sha} from '../git/main.ts'

/** A run's folder name under `.operator/runs/`, so it never climbs out of it. */
export const RunId = Schema.String.check(
  Schema.isPattern(/^[\w-][\w.-]*$/u)
).pipe(Schema.brand('Workflow.RunId'))
export type RunId = typeof RunId.Type

/** A sha256 of a Step's key parts, and its record's file name. */
export const StepRecordKey = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{64}$/u)
).pipe(Schema.brand('Workflow.StepRecordKey'))
export type StepRecordKey = typeof StepRecordKey.Type

export const RecordsMode = Schema.Literals(['resume', 'strict', 'fresh'])
export type RecordsMode = typeof RecordsMode.Type

/** Shard `index` of `count`, both counted from 1, as `--shard k/n` gives them. */
export class Shard extends Schema.Class<Shard, {readonly brand: unique symbol}>(
  'Workflow.Shard'
)({
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
}) {}

/**
 * A Step and the folder of untrusted Step Records that only its records are
 * taken from, as `--admit <step>=<folder>` gives them.
 */
export const Admission = Schema.Struct({
  step: Schema.String,
  from: Schema.String,
})
export type Admission = typeof Admission.Type

/** What a Step's key hashes. */
export const StepRecordKeyParts = Schema.Struct({
  workflow: Schema.String,
  step: Schema.String,
  input: Schema.Json,
  version: Schema.Int,
  build: Schema.String,
  tree: Sha,
})
export type StepRecordKeyParts = typeof StepRecordKeyParts.Type

/**
 * One Step's encoded result, with its key, its parts and its timing, and the
 * signature of a job that holds the records key.
 */
export const StepRecord = Schema.Struct({
  key: StepRecordKey,
  parts: StepRecordKeyParts,
  result: Schema.Json,
  startedAt: Schema.Int,
  endedAt: Schema.Int,
  signature: Schema.optionalKey(Schema.String),
})
export type StepRecord = typeof StepRecord.Type
