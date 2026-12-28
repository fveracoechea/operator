import type {Snapshot} from '../review-target/main.ts'
import type {Settings} from './schemas.ts'

import {Duration, Effect, Match, Option} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {GitHub} from '../github/main.ts'
import {ChecksNotPassed, GateFailed} from './errors.ts'
import {Gate, StopReason} from './schemas.ts'
import {GateTimeout} from './settings.ts'

export interface GateInput {
  readonly cwd: string
  readonly settings: Settings
  readonly snapshot: Snapshot
  readonly headWorktree: string
}

export interface ReviewedCodeInput {
  readonly cwd: string
  readonly snapshot: Snapshot
  readonly headWorktree: string
}

interface CommandsInput {
  readonly cwd: string
  readonly settings: Settings
}

interface ChecksInput {
  readonly cwd: string
  readonly settings: Settings
  readonly snapshot: Snapshot
}

/** The last lines of a failed command's output that a run keeps. */
const OUTPUT_LINES = 50

/** The exit code of a command that ran out of time, as `timeout` gives it. */
const TIMED_OUT = 124

function tail(text: string) {
  const lines = text.split('\n')
  return lines.slice(-OUTPUT_LINES - 1).join('\n')
}

/**
 * Runs the project's `gate.commands` in order, and fails at the first that
 * fails or runs past `GateTimeout`.
 */
const runCommands = Effect.fn('Review.gateCommands')(function* (
  input: CommandsInput
) {
  const {cwd, settings} = input
  const commands = settings.gate?.commands ?? []
  if (commands.length === 0) return Gate.cases.NotConfigured.make({})
  const timeout = yield* GateTimeout
  for (const command of commands) {
    const result = yield* Subprocess.run({
      cmd: ['bash', '-c', command],
      cwd,
    }).pipe(Effect.timeoutOption(timeout))
    if (Option.isNone(result))
      return yield* new GateFailed({
        command,
        exitCode: TIMED_OUT,
        output: `The command ran for more than ${Duration.format(timeout)}, so operator stopped it.\n`,
      })
    const {exitCode, stdout, stderr} = result.value
    if (exitCode !== 0)
      return yield* new GateFailed({
        command,
        exitCode,
        output: tail(`${stdout}${stderr}`),
      })
  }
  return Gate.cases.Passed.make({commands})
})

/**
 * Waits for the head commit's checks that `quality-checks` names, or those the
 * default match finds with none named.
 */
const waitForChecks = Effect.fn('Review.gateChecks')(function* (
  input: ChecksInput
) {
  const {cwd, settings, snapshot} = input
  if (settings['wait-for-checks'] === false) return Gate.cases.Skipped.make({})
  const github = yield* GitHub
  const checks = yield* github.waitForChecks({
    cwd,
    sha: snapshot.head,
    names: settings['quality-checks'] ?? [],
  })
  if (checks._tag !== 'Passed') return yield* new ChecksNotPassed({checks})
  return Gate.cases.ChecksPassed.make({checks: checks.checks})
})

/**
 * The gate before any Reviewer: the `ci` Profile waits for a pull request's
 * head commit checks, and otherwise `gate.commands` run on the reviewed code,
 * the developer's checkout for a working tree and the head worktree for a
 * pull request.
 */
export const runGate = Effect.fn('Review.gate')(function* (input: GateInput) {
  const {cwd, settings, snapshot, headWorktree} = input
  const profile = yield* DomainSpecificAgents.Profile
  return yield* Match.valueTags(snapshot, {
    WorkingTree: () => runCommands({cwd, settings}),
    PullRequest: () =>
      profile === 'ci'
        ? waitForChecks(input)
        : runCommands({cwd: headWorktree, settings}),
    Paths: () => Effect.die(new Error('A Paths target has no gate')),
  })
})

/**
 * The checkout that holds the reviewed code with the gate's install, which
 * outside CI is the head worktree for a pull request, since the developer's
 * checkout can sit on any branch.
 */
export const reviewedCode = Effect.fn('Review.reviewedCode')(function* (
  input: ReviewedCodeInput
) {
  const {cwd, snapshot, headWorktree} = input
  const profile = yield* DomainSpecificAgents.Profile
  return snapshot._tag === 'PullRequest' && profile !== 'ci'
    ? headWorktree
    : cwd
})

/** Why a gate that failed, or whose checks did not pass, stops the run. */
export function gateStop(error: ChecksNotPassed | GateFailed): StopReason {
  if (error._tag === 'Review.ChecksNotPassed')
    return StopReason.cases.ChecksNotPassed.make({checks: error.checks})
  const {command, exitCode, output} = error
  return StopReason.cases.GateFailed.make({command, exitCode, output})
}

/** Why a gate stops the run before any Reviewer, or undefined when it passed. */
export function stopReason(gate: Gate): StopReason | undefined {
  return Match.valueTags(gate, {
    NotConfigured: () => StopReason.cases.NoGateCommands.make({}),
    Passed: () => undefined,
    ChecksPassed: () => undefined,
    Skipped: () => undefined,
  })
}
