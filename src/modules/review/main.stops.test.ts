import type {PullState} from './main.ts'

import {describe, expect, test} from 'bun:test'

import {Sha} from '../git/main.ts'
import {ChecksNotPassed, GateFailed, Review} from './main.ts'

const COMMIT = Sha.make('c0ffee5'.padEnd(40, '0'))

/** A pull request whose newest Round is `round`, with blockers still open. */
function blockedAt(round: number): PullState {
  return {
    rounds: [1, round].map(at => ({
      id: at,
      state: 'CHANGES_REQUESTED',
      marker: {round: at, commit: COMMIT, reviewers: {}, openBlockers: 1},
    })),
    refusals: [],
    threads: [],
    labels: [],
    ownLabel: false,
  }
}

describe('Review.gateStop', () => {
  test('a failed gate command stops the run with its command, exit code and output', () => {
    const failed = new GateFailed({
      command: 'bun test',
      exitCode: 1,
      output: 'x',
    })
    expect(Review.gateStop(failed)).toEqual({
      _tag: 'GateFailed',
      command: 'bun test',
      exitCode: 1,
      output: 'x',
    })
  })

  test('checks that did not pass stop the run with their verdict', () => {
    const checks = {_tag: 'Missing', names: ['lint']} as const
    expect(Review.gateStop(new ChecksNotPassed({checks}))).toEqual({
      _tag: 'ChecksNotPassed',
      checks,
    })
  })
})

describe('Review.roundStop', () => {
  test('a pull request at the Round limit with a blocker open plans no Round, and names its last Round', () => {
    expect(Review.roundStop(blockedAt(Review.ROUND_LIMIT))).toEqual({
      _tag: 'RoundLimit',
      round: Review.ROUND_LIMIT,
    })
  })

  test('a pull request below the Round limit plans its next Round', () => {
    expect(Review.roundStop(blockedAt(Review.ROUND_LIMIT - 1))).toBeUndefined()
  })
})
