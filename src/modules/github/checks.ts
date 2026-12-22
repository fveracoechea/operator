import type {Sha} from '../git/main.ts'

import {Clock, Duration, Effect, Schedule, Schema} from 'effect'

import {GitHubError} from './errors.ts'
import {rest} from './gh.ts'
import {Checks} from './schemas.ts'

export interface WaitForChecksInput {
  readonly cwd: string
  readonly sha: Sha
  readonly names: readonly string[]
}

const POLL = Duration.seconds(10)
/** How long a check may take to appear on the head commit. */
const GRACE = Duration.toMillis(Duration.minutes(2))
/** How long the checks may run. */
const TIMEOUT = Duration.toMillis(Duration.minutes(20))

const PER_PAGE = 100
const MAX_PAGES = 5

/**
 * A check whose name holds the whole word lint, format or typecheck, so
 * "Lint, Format, Knip, Typecheck" matches and "Check oxlint rule drift" does
 * not.
 */
const DEFAULT_MATCH = /\b(?:lint|format|typecheck)\b/iu

/**
 * The jobs of the review round, which GitHub prefixes with the caller's job,
 * as in "lint-review / Plan the round", so a caller job named like a check
 * never makes the wait wait for the review itself.
 */
const OWN_JOBS = [
  'Plan the round',
  'Review the round',
  'Mutation testing (shard n/4)',
  'Post the round',
]

/** A skipped job checked nothing, so it counts as passed. */
const PASSING = new Set<string | null>(['success', 'neutral', 'skipped'])

const CheckRun = Schema.Struct({
  id: Schema.Int,
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  check_suite: Schema.NullOr(Schema.Struct({id: Schema.Int})),
})
type CheckRun = typeof CheckRun.Type

const CheckRunsPage = Schema.Struct({
  total_count: Schema.Int,
  check_runs: Schema.Array(CheckRun),
})

interface JudgeInput {
  readonly runs: readonly CheckRun[]
  readonly names: readonly string[]
  readonly elapsed: number
}

type Decided = Checks | undefined

function isOwnJob(name: string) {
  const job = name.replace(/\(shard \d\/4\)/u, '(shard n/4)')
  return OWN_JOBS.some(own => job.endsWith(` / ${own}`))
}

function failed(run: CheckRun) {
  return run.status === 'completed' && !PASSING.has(run.conclusion)
}

/**
 * The latest run of each name in each check suite, since two workflows can
 * share a job name, less a cancelled run that a newer run of its name in any
 * suite replaces, since a CI that cancels a superseded workflow run starts
 * the next one in a new suite.
 */
function latestByJob(runs: readonly CheckRun[]) {
  const byId = runs.toSorted((a, b) => a.id - b.id)
  const latest = [
    ...new Map(
      byId.map(run => [`${run.check_suite?.id} ${run.name}`, run])
    ).values(),
  ]
  return latest.filter(
    run =>
      run.conclusion !== 'cancelled' ||
      !latest.some(({id, name}) => name === run.name && id > run.id)
  )
}

function namesOf(runs: readonly CheckRun[]) {
  return [...new Set(runs.map(run => run.name))]
}

/**
 * Decides on one poll, or leaves it undecided: a failure decides at once, a
 * named check gets the grace period to appear, and the default match waits it
 * out before it passes, since a matching check can still appear.
 */
function judge(input: JudgeInput): Decided {
  const {runs, names, elapsed} = input
  const named = names.length > 0
  const checks = latestByJob(runs.filter(run => !isOwnJob(run.name)))
    .filter(run =>
      named ? names.includes(run.name) : DEFAULT_MATCH.test(run.name)
    )
    .toSorted((a, b) => a.name.localeCompare(b.name))
  const failure = checks.find(run => failed(run))
  if (failure !== undefined)
    return Checks.cases.Failed.make({
      check: failure.name,
      conclusion: failure.conclusion ?? 'failed',
    })
  const graceOver = elapsed >= GRACE
  const missing = names.filter(name => !checks.some(run => run.name === name))
  if (missing.length > 0 || checks.length === 0)
    return graceOver ? Checks.cases.Missing.make({names: missing}) : undefined
  const pending = checks.filter(run => run.status !== 'completed')
  if (pending.length > 0)
    return elapsed >= TIMEOUT
      ? Checks.cases.TimedOut.make({pending: namesOf(pending)})
      : undefined
  if (!named && !graceOver) return undefined
  return Checks.cases.Passed.make({checks: namesOf(checks)})
}

/**
 * Every check run on a commit, a page at a time, failing on a list longer than
 * the pages read so the wait never judges part of it as the whole.
 */
const checkRuns = Effect.fn('GitHub.checkRuns')(function* (
  input: WaitForChecksInput
) {
  const {cwd, sha} = input
  const runs: CheckRun[] = []
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const listed = yield* rest({
      cwd,
      path: `repos/{owner}/{repo}/commits/${sha}/check-runs?filter=latest&per_page=${PER_PAGE}&page=${page}`,
      schema: CheckRunsPage,
    })
    runs.push(...listed.check_runs)
    if (
      listed.check_runs.length < PER_PAGE ||
      runs.length >= listed.total_count
    )
      return runs
  }
  return yield* new GitHubError({
    reason: 'too-many-items',
    request: `api GET repos/{owner}/{repo}/commits/${sha}/check-runs`,
    detail: `The commit has more than ${MAX_PAGES * PER_PAGE} check runs.`,
  })
})

interface DecidedNowInput {
  readonly runs: readonly CheckRun[]
  readonly verdict: Decided
  readonly cancelledAt: ReadonlyMap<number, number>
  readonly at: number
  readonly start: number
}

/**
 * A cancelled check decides only once no newer run replaced it within the
 * grace period from when the wait first saw it cancelled, or at the timeout.
 */
function decidedNow(input: DecidedNowInput) {
  const {runs, verdict, cancelledAt, at, start} = input
  if (verdict?._tag !== 'Failed' || verdict.conclusion !== 'cancelled')
    return verdict
  const cancelled = latestByJob(runs).find(
    run => run.name === verdict.check && run.conclusion === 'cancelled'
  )
  const seen =
    cancelled === undefined ? at : (cancelledAt.get(cancelled.id) ?? at)
  if (at - seen >= GRACE || at - start >= TIMEOUT) return verdict
  return undefined
}

/** How many polls in a row may fail on GitHub's side before the wait fails. */
const RETRIES = 3

/** A 5xx or a rate limit, which the next poll can outlive. */
function isTransient(error: GitHubError) {
  return (
    error.reason === 'rate-limited' ||
    (error.reason === 'failed' && /\(HTTP 5\d\d\)/u.test(error.detail))
  )
}

/**
 * Polls the head commit's checks until they decide within the timeout, and
 * polls again after a 5xx or a rate limit, up to three times in a row.
 */
export const waitForChecks = Effect.fn('GitHub.waitForChecks')(function* (
  input: WaitForChecksInput
) {
  const start = yield* Clock.currentTimeMillis
  const cancelledAt = new Map<number, number>()
  for (;;) {
    const runs = yield* checkRuns(input).pipe(
      Effect.retry({
        while: isTransient,
        times: RETRIES,
        schedule: Schedule.spaced(POLL),
      })
    )
    const at = yield* Clock.currentTimeMillis
    for (const run of runs)
      if (run.conclusion === 'cancelled' && !cancelledAt.has(run.id))
        cancelledAt.set(run.id, at)
    const verdict = judge({runs, names: input.names, elapsed: at - start})
    const decided = decidedNow({runs, verdict, cancelledAt, at, start})
    if (decided !== undefined) return decided
    yield* Effect.sleep(POLL)
  }
})
