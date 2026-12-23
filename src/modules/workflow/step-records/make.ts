import type {StepRecordKey} from '../schemas.ts'
import type {StepRecordsShape} from './main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../../lib/files.ts'
import {StepRecord} from '../schemas.ts'

/**
 * One JSON file per record in `<folder>/step-records/`, named by its key, where
 * `folder` runs on each read and write.
 */
export function make(folder: Effect.Effect<string>) {
  function pathOf(key: StepRecordKey) {
    return Effect.map(folder, path => `${path}/step-records/${key}.json`)
  }
  return Effect.sync(
    () =>
      ({
        read: Effect.fn('StepRecords.read')(function* (key: StepRecordKey) {
          const path = yield* pathOf(key)
          return yield* Files.readJson({path, schema: StepRecord}).pipe(
            Effect.catchTag('SchemaError', () =>
              Effect.succeed(Option.none<StepRecord>())
            )
          )
        }),
        write: Effect.fn('StepRecords.write')(function* (record: StepRecord) {
          const path = yield* pathOf(record.key)
          yield* Files.writeJson({
            path,
            schema: StepRecord,
            value: record,
          }).pipe(Effect.orDie)
        }),
      }) satisfies StepRecordsShape
  )
}
