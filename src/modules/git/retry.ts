import type {GitFailed} from './errors.ts'

import {Effect, Schedule} from 'effect'

/**
 * Git dies on the admin folder of a worktree another process is still adding or
 * removing.
 */
const HALF_MADE = /failed to read .*\/worktrees\//u

/** Runs a git call again while another process's half-made worktree fails it. */
export function untilWhole<A, R>(effect: Effect.Effect<A, GitFailed, R>) {
  return Effect.retry(effect, {
    while: error => HALF_MADE.test(error.stderr),
    schedule: Schedule.spaced('50 millis'),
    times: 40,
  })
}
