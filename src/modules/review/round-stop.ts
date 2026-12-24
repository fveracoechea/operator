import type {PullState} from './schemas.ts'

import {Result} from 'effect'

import {decide, RoundEvent, roundStateOf} from './machine.ts'
import {StopReason} from './schemas.ts'

/**
 * Why a push plans no Round on a pull request, which is the Round limit with
 * the last Round the bot posted, or undefined when it plans one.
 */
export function roundStop(state: PullState): StopReason | undefined {
  const decided = Result.getOrThrow(
    decide({state: roundStateOf(state), event: RoundEvent.Plan()})
  )
  if (!decided.effects.some(({_tag}) => _tag === 'Stop')) return undefined
  return StopReason.cases.RoundLimit.make({
    round: Math.max(...state.rounds.map(({marker}) => marker.round)),
  })
}
