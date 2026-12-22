import type {RuleLinks} from './rules.ts'

import {Option} from 'effect'

import {Review} from '../../src/modules/review/main.ts'
import {outcomeOf} from './outcomes.ts'

/**
 * Every threshold of the ledger in one place: `windowDays` is how far back the
 * job reads pull requests by their last update, `lint` counts fixed findings
 * and `rewrite` counts disputes and escalations decided for the author, each
 * over at least `pulls` pull requests.
 */
export const THRESHOLDS = {
  windowDays: 28,
  lint: {count: 5, pulls: 3},
  rewrite: {count: 3, pulls: 2},
}

const OPERATOR = 'fveracoechea/operator'

export interface LedgerComment {
  author: string
  body: string
  url: string
}

/** One review thread, with its first comment first. */
export interface LedgerThread {
  url: string
  resolved: boolean
  resolvedBy?: string
  comments: LedgerComment[]
}

/** One review on a pull request, with its state as GitHub reports it. */
export interface LedgerReview {
  author: string
  state: string
  submittedAt: string
  body: string
}

export interface LedgerPull {
  repo: string
  url: string
  author: string
  merged: boolean
  closed: boolean
  threads: LedgerThread[]
  reviews: LedgerReview[]
  labeled: string[]
}

export interface Example {
  pull: string
  thread: string
}

/** The outcomes of every finding that cites one rule. */
export interface RuleRecord {
  key: string
  kind: string
  label: string
  url: string
  operator: boolean
  fixed: Example[]
  disputed: Example[]
  forAuthor: number
}

export interface Proposal {
  kind: 'lint' | 'rewrite'
  slug: string
  record: RuleRecord
}

/**
 * One record for each rule that a finding cites, in the order first seen.
 *
 * @see tooling/README.md, section `review-ledger/ledger.ts`
 */
export function ledgerOf(
  pulls: LedgerPull[],
  bot: string,
  links: RuleLinks
): RuleRecord[] {
  const records = new Map<string, RuleRecord>()
  for (const pull of pulls)
    for (const thread of pull.threads) {
      const outcome = outcomeOf(thread, pull, bot, links)
      const rule = outcome?.rule
      if (!rule) continue
      const record = records.get(rule.key) ?? {
        key: rule.key,
        kind: rule.kind,
        label: rule.label,
        url: rule.url,
        operator: rule.repo === OPERATOR,
        fixed: [],
        disputed: [],
        forAuthor: 0,
      }
      const example = {pull: pull.url, thread: thread.url}
      if (outcome.fixed) record.fixed.push(example)
      if (outcome.disputed) record.disputed.push(example)
      if (outcome.forAuthor) record.forAuthor += 1
      records.set(rule.key, record)
    }
  return [...records.values()]
}

function pullCount(examples: Example[]) {
  return new Set(examples.map(e => e.pull)).size
}

interface Threshold {
  count: number
  pulls: number
}

function passes(examples: Example[], input: Threshold) {
  const {count, pulls} = input
  return examples.length >= count && pullCount(examples) >= pulls
}

function slugOf(kind: Proposal['kind'], key: string) {
  const path = key
    .slice(`${OPERATOR}/`.length)
    .replace(/\.md(?=#|$)/, '')
    .replaceAll(/[^a-z0-9]+/gi, '-')
    .replaceAll(/^-|-$/g, '')
    .toLowerCase()
  return `${kind}-${path}`.slice(0, 120).replace(/-$/, '')
}

/** A proposal for each rule over a threshold, operator and project rules alike. */
function overThreshold(records: RuleRecord[]): Proposal[] {
  return records.flatMap(record => [
    ...(passes(record.fixed, THRESHOLDS.lint)
      ? [{kind: 'lint' as const, slug: slugOf('lint', record.key), record}]
      : []),
    ...(passes(record.disputed, THRESHOLDS.rewrite)
      ? [
          {
            kind: 'rewrite' as const,
            slug: slugOf('rewrite', record.key),
            record,
          },
        ]
      : []),
  ])
}

/** A proposal for each operator rule over a threshold, which the job opens. */
export function proposalsOf(records: RuleRecord[]) {
  return overThreshold(records).filter(p => p.record.operator)
}

/**
 * The job summary's counts: every rule with its counts, and each project rule
 * over a threshold, which needs a change in its own repository.
 */
export function summaryOf(records: RuleRecord[]) {
  const project = overThreshold(records).filter(p => !p.record.operator)
  return [
    '## Review ledger',
    '',
    `Agent review findings of the last ${THRESHOLDS.windowDays} days, by the rule they cite.`,
    '',
    ...(records.length === 0
      ? ['No finding cites a checked rule in this window.']
      : [
          '| Rule | Fixed | Disputed | Decided for the author |',
          '| --- | --- | --- | --- |',
          ...records.map(
            r =>
              `| [${r.label}](${r.url}) | ${r.fixed.length} | ${r.disputed.length} | ${r.forAuthor} |`
          ),
        ]),
    ...(project.length === 0
      ? []
      : [
          '',
          'These project rules passed a threshold. The job opens no pull request outside operator, so propose the change in the project:',
          '',
          ...project.map(
            p => `- ${p.kind}: [${p.record.label}](${p.record.url})`
          ),
        ]),
    '',
  ].join('\n')
}

export interface PublishedLineInput {
  proposal: Proposal
  action: string
  url?: string
}

/** The line of the job summary that says what the job did with a proposal. */
export function publishedLine(input: PublishedLineInput) {
  const {proposal, action, url} = input
  return `- ${proposal.kind} proposal for "${proposal.record.label}": ${action}${url ? `, ${url}` : ''}`
}

/**
 * The job summary's proposals before the job publishes any, or the proposals a
 * run without `--publish` leaves unpublished.
 */
export function proposalsSummary(proposals: Proposal[], publish: boolean) {
  if (proposals.length === 0)
    return '## Proposals\n\nNo operator rule passed its threshold, so the job opens no proposal.\n'
  return [
    '## Proposals',
    '',
    publish
      ? 'The job opens or updates a pull request for each proposal:'
      : 'This run has no `--publish`, so it opens no pull request for these proposals:',
    '',
    ...proposals.map(
      p => `- ${p.kind} proposal for "${p.record.label}", \`${p.slug}\``
    ),
    '',
  ].join('\n')
}

const MAX_EXAMPLES = 10

/** The counts of a proposal and links to its example threads, as Markdown. */
export function countsOf(input: Proposal) {
  const {kind, record} = input
  const examples = kind === 'lint' ? record.fixed : record.disputed
  return [
    '| Outcome | Findings | Pull requests |',
    '| --- | --- | --- |',
    `| Fixed by the author | ${record.fixed.length} | ${pullCount(record.fixed)} |`,
    `| Disputed, or escalated and decided for the author | ${record.disputed.length} | ${pullCount(record.disputed)} |`,
    `| Escalations decided for the author | ${record.forAuthor} | |`,
    '',
    `Example threads, ${Math.min(examples.length, MAX_EXAMPLES)} of ${examples.length}:`,
    '',
    ...examples.slice(0, MAX_EXAMPLES).map(e => `- ${e.thread}`),
  ].join('\n')
}

const ASK: Record<Proposal['kind'], string[]> = {
  lint: [
    'People fix findings under this rule again and again, so a lint rule can catch it before review.',
    'Write the lint rule, then mark the opinion `Enforced by:` with it, so no reviewer reads it again. Close this pull request when lint cannot check the rule.',
  ],
  rewrite: [
    'People dispute findings under this rule again and again, or a person decided its escalation for the author.',
    'Read the example threads. Then narrow the rule, add the disputed case to its `Not a finding:` line, lower its strength, or remove it.',
  ],
}

/** The proposal document that the pull request adds. */
export function proposalText(proposal: Proposal, date: string) {
  const {kind, record} = proposal
  return [
    `# ${kind === 'lint' ? 'A lint rule' : 'A rewrite'} for "${record.label}"`,
    '',
    `The weekly review ledger proposes this on ${date}, from the agent review rounds of the last ${THRESHOLDS.windowDays} days.`,
    `The rule is [${record.label}](${record.url}).`,
    '',
    ...ASK[kind],
    '',
    countsOf(proposal),
    '',
  ].join('\n')
}

/** The median and the 90th percentile of a list, by nearest rank. */
function spread(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  function rank(p: number) {
    return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0
  }
  return {median: rank(0.5), p90: rank(0.9)}
}

const HOUR = 3_600_000

/** How the agent review rounds of the window worked, for the job summary. */
export function roundsOf(
  pulls: LedgerPull[],
  bot: string,
  records: RuleRecord[]
) {
  const rounds = pulls.flatMap(pull => {
    const own = pull.reviews.flatMap(review => {
      const marker =
        review.author === bot
          ? Option.getOrUndefined(Review.readRoundMarker(review.body.trimEnd()))
          : undefined
      return marker ? [{...review, round: marker.round}] : []
    })
    return own.length === 0 ? [] : [{pull, own}]
  })
  const approvals = rounds.flatMap(({own}) => {
    const approval = own.find(r => r.state === 'APPROVED')
    if (!approval) return []
    const first = Math.min(...own.map(r => Date.parse(r.submittedAt)))
    return [Math.round((Date.parse(approval.submittedAt) - first) / HOUR)]
  })
  return {
    pulls: rounds.length,
    rounds: spread(rounds.map(({own}) => Math.max(...own.map(r => r.round)))),
    approved: approvals.length,
    needsHuman: rounds.filter(({pull}) => pull.labeled.includes('needs-human'))
      .length,
    forAuthor: records.reduce((n, r) => n + r.forAuthor, 0),
    disputes: records.reduce((n, r) => n + r.disputed.length, 0),
    hoursToApproval: spread(approvals),
  }
}

/** The round numbers of the window, as Markdown for the job summary. */
export function roundsText(stats: ReturnType<typeof roundsOf>) {
  if (stats.pulls === 0)
    return '## Rounds\n\nNo pull request had an agent review round in this window.\n'
  return [
    '## Rounds',
    '',
    `Agent review rounds of the last ${THRESHOLDS.windowDays} days.`,
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Pull requests with a round | ${stats.pulls} |`,
    `| Rounds per pull request, median and p90 | ${stats.rounds.median}, ${stats.rounds.p90} |`,
    `| Approved by the poster | ${stats.approved} |`,
    `| Reached \`needs-human\` | ${stats.needsHuman} |`,
    `| Escalations decided for the author | ${stats.forAuthor} |`,
    `| Disputes | ${stats.disputes} |`,
    `| First round to approval, median and p90 | ${stats.approved === 0 ? 'no approval' : `${stats.hoursToApproval.median} h, ${stats.hoursToApproval.p90} h`} |`,
    '',
  ].join('\n')
}
