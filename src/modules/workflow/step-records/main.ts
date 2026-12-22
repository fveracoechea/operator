import type {StepRecord, StepRecordKey} from '../schemas.ts'
import type {Effect, Option} from 'effect'

import {Context, Layer} from 'effect'

import {makeMemory} from './make-memory.ts'
import {make} from './make.ts'

export interface StepRecordsShape {
  readonly read: (
    key: StepRecordKey
  ) => Effect.Effect<Option.Option<StepRecord>>
  readonly write: (record: StepRecord) => Effect.Effect<void>
}

/** Where Step Records are kept: `.operator/step-records/` or memory. */
export class StepRecords extends Context.Service<
  StepRecords,
  StepRecordsShape
>()('operator/modules/workflow/step-records/StepRecords') {
  static readonly layerIn = (folder: Effect.Effect<string>) =>
    make(folder).pipe(Layer.effect(this))
  static readonly layerMemory = Layer.effect(this, makeMemory)
}
