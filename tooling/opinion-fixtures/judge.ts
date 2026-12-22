import type {ReviewerReport} from '../../src/modules/review/main.ts'

import {Match, Schema} from 'effect'

import {NICE_TO_HAVE_ONLY, ReviewerId} from '../../src/modules/review/main.ts'

/** The share of samples a fixture must hit, below which it is flaky. */
export const HIT_RATE_BAR = 0.8

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

/**
 * Attempts stop at the first hit and pass on any, as CI runs them, and samples
 * all run and must meet the bar, as a developer measures a prompt change.
 */
export const Mode = Schema.TaggedUnion({
  Attempts: {count: Count},
  Samples: {count: Count},
})
export type Mode = typeof Mode.Type

export const Kind = Schema.Literals(['flag', 'pass'])
export type Kind = typeof Kind.Type

/** One diff that one Reviewer must flag or pass by one opinion's heading. */
export const Fixture = Schema.Struct({
  id: Schema.String,
  reviewer: ReviewerId,
  kind: Kind,
  opinion: Schema.String,
})
export type Fixture = typeof Fixture.Type

/** One attempt or sample of a fixture: its Reviewer's report, or why none. */
export type Outcome =
  | {
      readonly _tag: 'Reported'
      readonly sample: number
      readonly report: ReviewerReport
    }
  | {
      readonly _tag: 'Incomplete'
      readonly sample: number
      readonly reason: string
    }

const SampleResult = Schema.Struct({
  sample: Schema.Int,
  outcome: Schema.Literals(['hit', 'miss', 'incomplete']),
  reason: Schema.optionalKey(Schema.String),
  blockers: Schema.Array(Schema.String),
})

const FixtureResult = Schema.Struct({
  ...Fixture.fields,
  samples: Schema.Array(SampleResult),
  hits: Schema.Int,
  runs: Schema.Int,
  passed: Schema.Boolean,
  problems: Schema.Array(Schema.String),
})
export type FixtureResult = typeof FixtureResult.Type

/** The report a run writes to its folder. */
export const Judged = Schema.Struct({
  mode: Mode,
  fixtures: Schema.Array(FixtureResult),
  passed: Schema.Boolean,
})
export type Judged = typeof Judged.Type

/** A Reviewer's findings, where Comment Sicko's report has none. */
function findingsOf(report: ReviewerReport) {
  return 'findings' in report ? report.findings : []
}

interface HitInput {
  readonly fixture: Fixture
  readonly report: ReviewerReport
}

/**
 * A flag diff hits when a finding cites its opinion, and a pass diff when none
 * does.
 */
export function hit(input: HitInput) {
  const {fixture, report} = input
  const cited = findingsOf(report).some(
    ({source}) =>
      source?.kind === 'opinion' && source.heading === fixture.opinion
  )
  return fixture.kind === 'flag' ? cited : !cited
}

interface SampleInput {
  readonly fixture: Fixture
  readonly outcome: Outcome
}

function sampleResult(input: SampleInput): typeof SampleResult.Type {
  const {fixture, outcome} = input
  if (outcome._tag === 'Incomplete')
    return {
      sample: outcome.sample,
      outcome: 'incomplete',
      reason: outcome.reason,
      blockers: [],
    }
  const {report} = outcome
  return {
    sample: outcome.sample,
    outcome: hit({fixture, report}) ? 'hit' : 'miss',
    blockers: findingsOf(report)
      .filter(
        ({tier, category}) =>
          tier === 'blocker' && NICE_TO_HAVE_ONLY.includes(category)
      )
      .map(({category}) => category),
  }
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

interface VerdictInput {
  readonly mode: Mode
  readonly fixture: Fixture
  readonly hits: number
  readonly runs: number
  readonly reported: number
}

function attemptsProblem(input: VerdictInput) {
  const {fixture, runs, reported} = input
  const attempts = plural(runs, 'attempt')
  if (reported === 0) return `${fixture.id} gave no report on ${attempts}.`
  const verb = fixture.kind === 'flag' ? 'missed' : 'flagged'
  return `${fixture.id} ${verb} "${fixture.opinion}" on ${attempts}.`
}

function missed(input: VerdictInput) {
  const {mode, fixture, hits, runs} = input
  return Match.valueTags(mode, {
    Attempts: () => (hits > 0 ? [] : [attemptsProblem(input)]),
    Samples: () =>
      hits >= HIT_RATE_BAR * runs
        ? []
        : [
            `${fixture.id} hit "${fixture.opinion}" in ${hits} of ${runs} samples, under the ${HIT_RATE_BAR * 100}% bar.`,
          ],
  })
}

interface FixtureInput {
  readonly fixture: Fixture
  readonly outcomes: readonly Outcome[]
}

export interface JudgeInput {
  readonly mode: Mode
  readonly fixtures: readonly FixtureInput[]
}

function judgeFixture(mode: Mode, input: FixtureInput): FixtureResult {
  const {fixture, outcomes} = input
  const samples = outcomes.map(outcome => sampleResult({fixture, outcome}))
  const hits = samples.filter(({outcome}) => outcome === 'hit').length
  const runs = samples.length
  const reported = samples.filter(
    ({outcome}) => outcome !== 'incomplete'
  ).length
  const problems = [
    ...missed({mode, fixture, hits, runs, reported}),
    ...samples.flatMap(({sample, blockers}) =>
      blockers.map(
        category =>
          `${fixture.id} wrote a ${category} finding as a blocker in sample ${sample}, and that category is never one.`
      )
    ),
  ]
  return {
    ...fixture,
    samples,
    hits,
    runs,
    passed: problems.length === 0,
    problems,
  }
}

/**
 * Judges every fixture's attempts or samples from the Reviewers' reports, and
 * fails a finding in a nice-to-have-only category written as a blocker.
 */
export function judge(input: JudgeInput): Judged {
  const {mode} = input
  const fixtures = input.fixtures.map(fixture => judgeFixture(mode, fixture))
  return {
    mode,
    fixtures,
    passed: fixtures.every(({passed}) => passed),
  }
}

function verdictLine(judged: Judged) {
  const failed = judged.fixtures.filter(({passed}) => !passed).length
  const outcome =
    failed === 0
      ? 'Every fixture passed'
      : `${failed} of ${plural(judged.fixtures.length, 'fixture')} failed`
  const rule = Match.valueTags(judged.mode, {
    Attempts: ({count}) =>
      `with up to ${plural(count, 'attempt')} each and a pass on any hit`,
    Samples: ({count}) =>
      `each hitting at least ${HIT_RATE_BAR * 100}% of its ${plural(count, 'sample')}`,
  })
  return `${outcome}, ${rule}.`
}

/** The report as Markdown, for the run folder and the CI job summary. */
export function markdown(judged: Judged) {
  const problems = judged.fixtures.flatMap(fixture => fixture.problems)
  return [
    '## Opinion fixtures',
    '',
    verdictLine(judged),
    '',
    '| Fixture | Opinion | Hits | Result |',
    '| --- | --- | --- | --- |',
    ...judged.fixtures.map(
      ({id, opinion, hits, runs, passed}) =>
        `| ${id} | ${opinion} | ${hits} of ${runs} | ${passed ? 'passed' : 'failed'} |`
    ),
    '',
    ...(problems.length === 0
      ? []
      : [...problems.map(problem => `- ${problem}`), '']),
  ].join('\n')
}
