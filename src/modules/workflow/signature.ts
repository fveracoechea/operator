import type {StepRecord, StepRecordKey} from './schemas.ts'
import type {StepRecordsShape} from './step-records/main.ts'

import {Config, Effect, Option, Redacted, Schema} from 'effect'

import {canonical} from './key.ts'

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json))

/**
 * A variable and never a flag, because every process on the machine can read
 * another's arguments.
 */
const FromEnvironment = Config.option(Config.Redacted('OPERATOR_RECORDS_KEY'))

/**
 * The key that signs Step Records, or none when the variable is unset or
 * blank, as GitHub gives a secret the caller did not pass.
 */
const recordsKey = Effect.gen(function* () {
  const given = yield* FromEnvironment.pipe(Effect.orDie)
  return Option.filter(given, key => Redacted.value(key).trim() !== '')
})

interface SignatureInput {
  readonly record: StepRecord
  readonly key: Redacted.Redacted
}

/**
 * The HMAC-SHA256 under `key` of the record's key, parts, result and times as
 * canonical JSON.
 */
const signatureOf = Effect.fnUntraced(function* (input: SignatureInput) {
  const {record, key} = input
  const {parts, result, startedAt, endedAt} = record
  const text = yield* encodeJson(
    canonical({key: record.key, parts, result, startedAt, endedAt})
  ).pipe(Effect.orDie)
  return new Bun.CryptoHasher('sha256', Redacted.value(key).trim())
    .update(text)
    .digest('hex')
})

/** Whether the record carries the signature `key` gives it. */
const isSigned = Effect.fnUntraced(function* (input: SignatureInput) {
  const {signature} = input.record
  if (signature === undefined) return false
  const computed = yield* signatureOf(input)
  const expected = Buffer.from(computed)
  const given = Buffer.from(signature)
  return (
    given.length === expected.length && crypto.timingSafeEqual(given, expected)
  )
})

/**
 * `records` as a job that holds the records key uses them: every write is
 * signed, and a record without that key's signature reads as none, so only a
 * job with the key can write a record this one replays, and `records`
 * unchanged when no key is set.
 */
export const signed = Effect.fnUntraced(function* (records: StepRecordsShape) {
  const signing = yield* recordsKey
  if (Option.isNone(signing)) return records
  const key = signing.value
  return {
    read: Effect.fn('StepRecords.readSigned')(function* (
      recordKey: StepRecordKey
    ) {
      const read = yield* records.read(recordKey)
      if (Option.isNone(read)) return read
      const valid = yield* isSigned({record: read.value, key})
      return valid ? read : Option.none<StepRecord>()
    }),
    write: Effect.fn('StepRecords.writeSigned')(function* (record: StepRecord) {
      const signature = yield* signatureOf({record, key})
      yield* records.write({...record, signature})
    }),
  } satisfies StepRecordsShape
})
