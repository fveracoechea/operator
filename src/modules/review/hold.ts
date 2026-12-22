import type {IncompleteReviewer, RoundContext} from './schemas.ts'

import {Result} from 'effect'

import {RoundHeld} from './errors.ts'
import {isOptIn} from './roster.ts'

/**
 * The reason a CI job gives a Reviewer whose Step Record an earlier job did not
 * write.
 */
export const NO_RECORD = 'no-record'

/**
 * The round run's attempt that posts a Reviewer with no record as not
 * completed.
 */
export const LAST_ATTEMPT = 3

export interface HoldRoundInput {
  readonly incomplete: readonly IncompleteReviewer[]
  readonly context: RoundContext
}

/**
 * Holds a Round while a Reviewer has no Step Record and the round run has
 * attempts left, so a re-run of its failed jobs retries only that Reviewer; an
 * opt-in Reviewer never holds it.
 */
export function holdRound(
  input: HoldRoundInput
): Result.Result<void, RoundHeld> {
  const {incomplete, context} = input
  const attempt = context.attempt ?? 1
  const missing = incomplete
    .filter(({reviewer, reason}) => reason === NO_RECORD && !isOptIn(reviewer))
    .map(({reviewer}) => reviewer)
  if (missing.length === 0 || attempt >= LAST_ATTEMPT)
    return Result.succeed(undefined)
  return Result.fail(
    new RoundHeld({
      reviewers: missing,
      run: context.run,
      attempt,
      last: LAST_ATTEMPT,
    })
  )
}
