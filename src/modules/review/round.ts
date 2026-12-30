import type {FileRanges, LineRange, Sha} from '../git/main.ts'
import type {
  EarlierRound,
  Plan,
  PullState,
  ReviewerPlan,
  RosterId,
  RoundWork,
  Settings,
  Trigger,
} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Git} from '../git/main.ts'
import {DEFAULT_SELECTION} from '../mutation-testing/main.ts'
import {planReview} from './plan.ts'

export interface PlanRoundInput {
  readonly cwd: string
  readonly files: readonly FileRanges[]
  readonly settings: Settings
  readonly state: PullState
  readonly head: Sha
  readonly base: Sha
}

const ADR_FOLDER = 'docs/adr/'

/** The paths whose change needs a person, with the first reason that matches. */
const WATCHED: readonly (readonly [readonly string[], string])[] = [
  [['.github/workflows/**', '.github/actions/**'], 'changes a workflow'],
  [['.github/agent-review.json'], 'changes the review settings'],
  [
    [
      '**/.oxlintrc*',
      '**/oxlint.config.*',
      '**/.eslintrc*',
      '**/eslint.config.*',
      'src/oxlint*',
      'src/modules/lint-rules/**',
    ],
    'changes the lint config',
  ],
  [['**/skills/**'], 'changes a skill'],
]

interface MatchesInput {
  readonly globs: readonly string[]
  readonly path: string
}

function matches(input: MatchesInput) {
  const {globs, path} = input
  return globs.some(glob => new Bun.Glob(glob).match(path))
}

interface SectionInput {
  readonly text: string
  readonly name: string
}

/** The trimmed text of an ADR's `## Status` or `## Decision` section. */
function adrSection(input: SectionInput) {
  const lines = input.text.split('\n')
  const heading = new RegExp(String.raw`^##\s+${input.name}\s*$`, 'iu')
  const start = lines.findIndex(line => heading.test(line))
  if (start === -1) return undefined
  const end = lines.findIndex(
    (line, index) => index > start && /^#{1,2}\s/u.test(line)
  )
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n')
    .trim()
}

interface AdrChangeInput {
  readonly before: Option.Option<string>
  readonly after: Option.Option<string>
}

/** Any status change counts, so no bot approves an ADR on its way to Accepted. */
function adrChange(input: AdrChangeInput) {
  const {before, after} = input
  if (Option.isNone(before)) return 'adds an ADR'
  if (Option.isNone(after)) return 'deletes an ADR'
  for (const [name, reason] of [
    ['Status', "changes an ADR's status"],
    ['Decision', "changes an ADR's decision"],
  ] as const)
    if (
      adrSection({text: after.value, name}) !==
      adrSection({text: before.value, name})
    )
      return reason
  return undefined
}

interface TriggersInput {
  readonly cwd: string
  readonly base: Sha
  readonly head: Sha
}

/**
 * The fixed triggers: changes that need a person whatever the Reviewers find,
 * such as a workflow, the lint config, a skill, or an ADR's decision.
 */
export const triggersOf = Effect.fnUntraced(function* (input: TriggersInput) {
  const {cwd, base, head} = input
  const git = yield* Git
  const changed = yield* git.diffNames({cwd, from: base, to: head})
  const found = yield* Effect.forEach(
    changed,
    path =>
      Effect.gen(function* () {
        if (path.startsWith(ADR_FOLDER) && path.endsWith('.md')) {
          const reason = adrChange({
            before: yield* git.show({cwd, commit: base, path}),
            after: yield* git.show({cwd, commit: head, path}),
          })
          return reason === undefined ? [] : [{path, reason}]
        }
        const watched = WATCHED.find(([globs]) => matches({globs, path}))
        return watched === undefined ? [] : [{path, reason: watched[1]}]
      }),
    {concurrency: 'unbounded'}
  )
  return found.flat() satisfies readonly Trigger[]
})

function newestFirst(rounds: readonly EarlierRound[]) {
  return rounds.toSorted((a, b) => b.marker.round - a.marker.round)
}

interface LastReadInput {
  readonly rounds: readonly EarlierRound[]
  readonly reviewer: RosterId
}

/** A Reviewer last read the commit of the latest Round it did not fail. */
function lastRead(input: LastReadInput) {
  return newestFirst(input.rounds).find(({marker}) => {
    const status = marker.reviewers[input.reviewer]
    return status === 'passed' || status === 'findings'
  })?.marker.commit
}

interface SinceInput {
  readonly cwd: string
  readonly since: Sha | undefined
  readonly head: Sha
}

/** Whether `since` is still in the head's history, which a force push can end. */
const inHistory = Effect.fnUntraced(function* (input: SinceInput) {
  const {cwd, since, head} = input
  if (since === undefined) return false
  const git = yield* Git
  const known = yield* git.resolve({cwd, rev: since})
  if (Option.isNone(known)) return false
  const base = yield* git.mergeBase({cwd, head, base: since})
  return Option.isSome(base) && base.value === since
})

/**
 * A test file, whose change since a Round can let through a mutant that the
 * Round's tests killed.
 */
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/u

/**
 * Mutation testing starts at the commit of the newest Round where it passed,
 * so a later Round repeats no survivor from before it, and at the base once a
 * force push took that commit out of the history or a test changed since it.
 */
interface MutationSinceInput {
  readonly cwd: string
  readonly head: Sha
  readonly rounds: readonly EarlierRound[]
  readonly settings: Settings
}

const mutationSinceOf = Effect.fnUntraced(function* (
  input: MutationSinceInput
) {
  const {cwd, head, settings} = input
  if (settings['mutation-testing'] !== true) return {}
  const pass = newestFirst(input.rounds).find(
    ({marker}) => marker.mutation === 'passed'
  )?.marker
  const selection = settings['mutation-selection'] ?? DEFAULT_SELECTION
  if (pass?.mutationSelection !== selection) return {}
  const since = pass.commit
  const kept = yield* inHistory({cwd, since, head})
  if (!kept) return {}
  const git = yield* Git
  const changed = yield* git.diffNames({cwd, from: since, to: head})
  return changed.some(path => TEST_FILE.test(path))
    ? {}
    : {mutationSince: since}
})

interface OverlapInput {
  readonly range: LineRange
  readonly since: LineRange
}

function overlap(input: OverlapInput): readonly LineRange[] {
  const {range, since} = input
  const start = Math.max(range.start, since.start)
  const end = Math.min(range.end, since.end)
  return start <= end ? [{start, end}] : []
}

interface IntersectInput {
  readonly files: readonly FileRanges[]
  readonly changed: readonly FileRanges[]
}

/** The lines in both sets of ranges, file by file. */
function intersect(input: IntersectInput): readonly FileRanges[] {
  const {files, changed} = input
  return files.flatMap(({path, ranges}) => {
    const other = changed.find(file => file.path === path)?.ranges ?? []
    const both = ranges.flatMap(range =>
      other.flatMap(since => overlap({range, since}))
    )
    return both.length === 0 ? [] : [{path, ranges: both}]
  })
}

interface WorkInput {
  readonly cwd: string
  readonly files: readonly FileRanges[]
  readonly since: Sha | undefined
  readonly head: Sha
}

interface Work {
  readonly work: RoundWork
  readonly lines: readonly FileRanges[]
}

/**
 * A Reviewer that never completed owes its full review; a later Round reads
 * the added lines changed since the commit it last read, or every added line
 * once a force push took that commit out of the history.
 */
const workOf = Effect.fnUntraced(function* (input: WorkInput) {
  const {cwd, files, since, head} = input
  if (since === undefined)
    return {work: {_tag: 'Full'}, lines: files} satisfies Work
  if (!(yield* inHistory({cwd, since, head})))
    return {work: {_tag: 'Whole', since}, lines: files} satisfies Work
  const git = yield* Git
  const changed = yield* git.addedRanges({cwd, from: since, to: head})
  return {
    work: {_tag: 'Since', since},
    lines: intersect({files, changed}),
  } satisfies Work
})

/**
 * Plans a Round: its number, each Reviewer's work, lines and open threads, the
 * fixed triggers, and the Reviewers with no line to read and no thread to
 * judge, which keep the status of the last Round they ran in.
 */
export const planRound = Effect.fn('Review.planRound')(function* (
  input: PlanRoundInput
) {
  const {cwd, settings, state, head, base} = input
  const plan = planReview({files: input.files, settings})
  const round = (newestFirst(state.rounds)[0]?.marker.round ?? 0) + 1
  const triggers = yield* triggersOf({cwd, base, head})
  const planned = yield* Effect.forEach(
    plan.reviewers,
    reviewer =>
      Effect.gen(function* () {
        const {work, lines} = yield* workOf({
          cwd,
          files: plan.files,
          since: lastRead({rounds: state.rounds, reviewer: reviewer.reviewer}),
          head,
        })
        const threads = state.threads.filter(
          thread => !thread.resolved && thread.reviewer === reviewer.reviewer
        )
        return {...reviewer, work, lines, threads} satisfies ReviewerPlan
      }),
    {concurrency: 'unbounded'}
  )
  const idle = planned.filter(
    ({work, lines, threads}) =>
      work._tag === 'Since' && lines.length === 0 && threads.length === 0
  )
  const mutation = yield* mutationSinceOf({
    cwd,
    head,
    settings,
    rounds: state.rounds,
  })
  return {
    files: plan.files,
    reviewers: planned.filter(reviewer => !idle.includes(reviewer)),
    round: {
      round,
      triggers,
      skipped: idle.map(({reviewer}) => reviewer),
      ...mutation,
    },
  } satisfies Plan
})
