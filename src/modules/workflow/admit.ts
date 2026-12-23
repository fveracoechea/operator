import type {Admission} from './schemas.ts'
import type {StepRecordsShape} from './step-records/main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {keyOf} from './key.ts'
import {StepRecord} from './schemas.ts'

export interface AdmitInput extends Admission {
  readonly workflow: string
  readonly records: StepRecordsShape
}

/**
 * Takes from a folder of untrusted Step Records only the records of one Step
 * of one Workflow, each written under the key its own parts hash to, so no
 * file in the folder can stand in for another Step's record.
 */
export const admit = Effect.fn('Workflow.admit')(function* (input: AdmitInput) {
  const {workflow, step, from, records} = input
  const files = (yield* Files.entries(from)).filter(
    entry => entry.isFile && entry.name.endsWith('.json')
  )
  const admitted = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file) {
      const read = yield* Files.readJson({
        path: `${from}/${file.name}`,
        schema: StepRecord,
      }).pipe(
        Effect.catchTag('SchemaError', () =>
          Effect.succeed(Option.none<StepRecord>())
        )
      )
      if (Option.isNone(read)) return false
      const {parts} = read.value
      if (parts.workflow !== workflow || parts.step !== step) return false
      const key = yield* keyOf(parts)
      yield* records.write({...read.value, key})
      return true
    }),
    {concurrency: 1}
  )
  yield* Effect.logInfo(
    `Admitted ${admitted.filter(Boolean).length} of ${files.length} Step Records as ${workflow}/${step} from ${from}`
  )
})
