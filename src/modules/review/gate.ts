import type {Snapshot} from '../review-target/main.ts'
import type {Settings} from './schemas.ts'

import {Duration, Effect, Match} from 'effect'

import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {GitHub} from '../github/main.ts'
import {Workflow} from '../workflow/main.ts'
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
  readonly snapshot: Snapshot
}

interface ChecksInput {
  readonly cwd: string
  readonly settings: Settings
  readonly snapshot: Snapshot
}

/** The exit code of a command that ran out of time, as `timeout` gives it. */
const TIMED_OUT = 124
const NOT_STARTED = 126

/**
 * Runs the project's `gate.commands` in order, and fails at the first that
 * fails or runs past `GateTimeout`.
 */
const runCommands = Effect.fn('Review.gateCommands')(function* (
  input: CommandsInput
) {
  const {cwd, settings, snapshot} = input
  const commands = settings.gate?.commands ?? []
  if (commands.length === 0) return Gate.cases.NotConfigured.make({})
  const timeout = yield* GateTimeout
  for (const [index, command] of commands.entries()) {
    const result = yield* runGateCommand({command, cwd, timeout})
    if (result === undefined) continue
    const {exitCode, log, truncated, started} = result
    const detail =
      exitCode === undefined
        ? started
          ? `The command ran for more than ${Duration.format(timeout)}, so operator stopped it.`
          : 'Make sure Bash is installed and on PATH and the gate working directory is accessible, then rerun the review.'
        : undefined
    return yield* new GateFailed({
      command: result.command,
      commandIndex: index + 1,
      cwd,
      head: snapshot.head,
      base: snapshot.base,
      exitCode: exitCode ?? (started ? TIMED_OUT : NOT_STARTED),
      started,
      truncated,
      output: started
        ? 'Captured output is kept in the private diagnostics artifact.'
        : 'No command output was captured because Bash could not start.',
      ...(started
        ? {log: detail === undefined ? log : `${detail}\n${log}`}
        : {}),
      ...(detail === undefined ? {} : {detail}),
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
  const {settings, snapshot, headWorktree} = input
  const profile = yield* DomainSpecificAgents.Profile
  return yield* Match.valueTags(snapshot, {
    WorkingTree: () => runCommands(input),
    PullRequest: () =>
      profile === 'ci'
        ? waitForChecks(input)
        : runCommands({cwd: headWorktree, settings, snapshot}),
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

export function gateStop(error: ChecksNotPassed | GateFailed) {
  if (error._tag === 'Review.ChecksNotPassed')
    return StopReason.cases.ChecksNotPassed.make({checks: error.checks})
  const {_tag, log: _log, ...status} = error
  return StopReason.cases.GateFailed.make(status)
}

export const recordGateStop = Effect.fnUntraced(function* (
  error: ChecksNotPassed | GateFailed
) {
  const reason = gateStop(error)
  if (
    reason._tag !== 'GateFailed' ||
    error._tag !== 'Review.GateFailed' ||
    error.log === undefined
  )
    return reason
  const workflow = yield* Workflow
  return yield* workflow
    .privateArtifact({name: 'gate-failure.log', text: error.log})
    .pipe(
      Effect.map(diagnostics => ({...reason, diagnostics})),
      Effect.catchTag('Files.PrivateWriteFailed', () =>
        Effect.succeed({
          ...reason,
          output: 'The private diagnostics artifact could not be saved.',
          diagnosticsUnavailable: true,
        })
      )
    )
})

/** Why a gate stops the run before any Reviewer, or undefined when it passed. */
export function stopReason(gate: Gate): StopReason | undefined {
  return Match.valueTags(gate, {
    NotConfigured: () => StopReason.cases.NoGateCommands.make({}),
    Passed: () => undefined,
    ChecksPassed: () => undefined,
    Skipped: () => undefined,
  })
}
