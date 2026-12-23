import type {StepRecordKey} from '../schemas.ts'
import type {StepRecordsShape} from './main.ts'

import {Effect, Option, Ref, Schema} from 'effect'

import {StepRecord} from '../schemas.ts'

const encode = Schema.encodeEffect(StepRecord)
const decode = Schema.decodeUnknownOption(StepRecord)

/** Encoded records in a `Ref`, so a read decodes the way a file read does. */
export const makeMemory = Effect.gen(function* () {
  const records = yield* Ref.make<ReadonlyMap<StepRecordKey, unknown>>(
    new Map()
  )
  return {
    read: Effect.fn('StepRecords.read')(function* (key: StepRecordKey) {
      const stored = (yield* Ref.get(records)).get(key)
      return stored === undefined ? Option.none<StepRecord>() : decode(stored)
    }),
    write: Effect.fn('StepRecords.write')(function* (record: StepRecord) {
      const encoded = yield* encode(record).pipe(Effect.orDie)
      yield* Ref.update(records, all => new Map(all).set(record.key, encoded))
    }),
  } satisfies StepRecordsShape
})
