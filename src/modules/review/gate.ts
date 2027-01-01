import type {Snapshot} from '../review-target/main.ts'
import type {Settings} from './schemas.ts'

import {Duration, Effect, Match} from 'effect'

import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {GitHub} from '../github/main.ts'
import {ChecksNotPassed, GateFailed} from './errors.ts'
import {runGateCommand} from './gate-output.ts'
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

/** The exit code of a command that ran out of time, as `timeout` gives it. */
const TIMED_OUT = 124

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
    const process = {cmd: ['bash', '-c', command], cwd}
    const result = yield* runGateCommand({command, process, timeout})
    if (result === undefined) continue
    const {exitCode, output, log, truncated} = result
    const timedOut =
      exitCode === undefined
        ? `The command ran for more than ${Duration.format(timeout)}, so operator stopped it.`
        : undefined
    const prefix = timedOut === undefined ? '' : `${timedOut}\n`
    return yield* new GateFailed({
      command: result.command,
      cwd,
      exitCode: exitCode ?? TIMED_OUT,
      output: prefix + output,
      log: prefix + log,
      ...(truncated ? {truncated} : {}),
      ...(timedOut === undefined ? {} : {timedOut}),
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
  const {command, exitCode, output, cwd, timedOut, truncated} = error
  return StopReason.cases.GateFailed.make({
    command,
    exitCode,
    output,
    ...(cwd === undefined ? {} : {cwd}),
    ...(timedOut === undefined ? {} : {timedOut}),
    ...(truncated === undefined ? {} : {truncated}),
  })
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
