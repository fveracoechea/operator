import {DateTime, Effect, Random} from 'effect'

import {RunId} from './schemas.ts'

const RUN_STAMP = /[-:]|\.\d+Z$/gu

/**
 * A run id from the time and a random suffix, as a run gets when none is
 * chosen.
 */
export const newRunId = Effect.gen(function* () {
  const now = yield* DateTime.now
  const stamp = DateTime.formatIso(now).replaceAll(RUN_STAMP, '')
  const suffix = yield* Random.nextIntBetween(0, 0xff_ff_ff)
  return RunId.make(`${stamp}-${suffix.toString(16).padStart(6, '0')}`)
})
