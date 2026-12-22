import type {MutationTimings} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {TimingsFile} from './schemas.ts'

export interface ReadTimingsInput {
  readonly path: string
}

export interface WriteTimingsInput {
  readonly path: string
  readonly timings: MutationTimings
}

/** The file of each unit's earlier run time, which a missing or bad file lacks. */
export const Timings = {
  readTimings: Effect.fn('MutationTesting.readTimings')(function* (
    input: ReadTimingsInput
  ) {
    const file = yield* Files.readJson({
      path: input.path,
      schema: TimingsFile,
    }).pipe(Effect.orElseSucceed(() => Option.none<typeof TimingsFile.Type>()))
    return Option.match(file, {
      onNone: (): MutationTimings => ({}),
      onSome: ({units}) => units,
    })
  }),
  writeTimings: Effect.fn('MutationTesting.writeTimings')(function* (
    input: WriteTimingsInput
  ) {
    const {path, timings} = input
    yield* Files.writeJson({
      path,
      schema: TimingsFile,
      value: {version: 1, units: timings},
    }).pipe(Effect.orDie)
  }),
}
