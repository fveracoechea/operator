import type {StepRecord, StepRecordKeyParts} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {StepRecordKey} from './schemas.ts'

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json))

/** A value with no JSON form, which would hash as `{}` or `null`. */
function isNotJson(value: unknown) {
  return (
    value instanceof Date ||
    value instanceof Map ||
    value instanceof Set ||
    typeof value === 'bigint' ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  )
}

/**
 * Plain JSON with every object's keys sorted, so equal values give equal text
 * whatever order their keys were written in, and a value JSON cannot hold
 * throws, since two of them would share one key.
 */
export function canonical(value: unknown): Schema.Json {
  if (isNotJson(value))
    throw new TypeError(
      `A Step input holds only plain JSON, and this one holds ${Object.prototype.toString.call(value)}. Encode it with a Schema first.`
    )
  if (Array.isArray(value)) return value.map(item => canonical(item))
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .toSorted(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, item]) => [name, canonical(item)])
    )
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
  )
    return value
  return null
}

/** The sha256 of the parts as canonical JSON. */
export const keyOf = Effect.fnUntraced(function* (parts: StepRecordKeyParts) {
  const text = yield* encodeJson(canonical(parts)).pipe(Effect.orDie)
  const hash = new Bun.CryptoHasher('sha256').update(text).digest('hex')
  return StepRecordKey.make(hash)
})

export interface IsRecordOfInput {
  readonly record: StepRecord
  readonly key: StepRecordKey
}

/**
 * Whether the record's parts hash to `key`, so it is a record of the Step that
 * `key` names, whatever file it was read from.
 */
export const isRecordOf = Effect.fnUntraced(function* (input: IsRecordOfInput) {
  const {record, key} = input
  return (yield* keyOf(record.parts)) === key
})
