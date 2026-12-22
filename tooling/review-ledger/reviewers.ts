import type {LedgerPull} from './ledger.ts'
import type {RuleLinks} from './rules.ts'

import {outcomeOf} from './outcomes.ts'

/** A count of findings and of each outcome. */
export interface Counts {
  findings: number
  fixed: number
  disputed: number
  ignored: number
}

/** The outcomes of one reviewer's findings in one category. */
export interface ReviewerRow extends Counts {
  reviewer: string
  category: string
  rule: boolean
}

const NONE: Counts = {findings: 0, fixed: 0, disputed: 0, ignored: 0}

function add(into: Counts, from: Counts) {
  into.findings += from.findings
  into.fixed += from.fixed
  into.disputed += from.disputed
  into.ignored += from.ignored
}

/** The category of a finding whose marker was posted before it held one. */
export const UNKNOWN = 'unknown'

/**
 * One row for each reviewer, category and whether the findings cite a rule,
 * with every finding of the bot counted, by reviewer and then category.
 *
 * @see tooling/README.md, section `review-ledger/reviewers.ts`
 */
export function reviewersOf(
  pulls: LedgerPull[],
  bot: string,
  links: RuleLinks
): ReviewerRow[] {
  const rows = new Map<string, ReviewerRow>()
  for (const pull of pulls)
    for (const thread of pull.threads) {
      const outcome = outcomeOf(thread, pull, bot, links)
      if (!outcome) continue
      const {reviewer, category = UNKNOWN} = outcome.marker
      const rule = outcome.rule !== undefined
      const key = JSON.stringify([reviewer, category, rule])
      const row = rows.get(key) ?? {reviewer, category, rule, ...NONE}
      add(row, {
        findings: 1,
        fixed: Number(outcome.fixed),
        disputed: Number(outcome.disputed),
        ignored: Number(outcome.ignored),
      })
      rows.set(key, row)
    }
  return [...rows.values()].sort(
    (a, b) =>
      a.reviewer.localeCompare(b.reviewer) ||
      a.category.localeCompare(b.category)
  )
}

function byReviewer(rows: ReviewerRow[]) {
  const totals = new Map<string, Counts & {reviewer: string}>()
  for (const row of rows) {
    const total = totals.get(row.reviewer) ?? {reviewer: row.reviewer, ...NONE}
    add(total, row)
    totals.set(row.reviewer, total)
  }
  return [...totals.values()]
}

/**
 * The job summary's findings: every finding by reviewer and outcome, and the
 * findings that cite no rule by reviewer and category.
 */
export function reviewersText(rows: ReviewerRow[]) {
  if (rows.length === 0)
    return '## Findings\n\nNo agent review finding in this window.\n'
  const noRule = rows.filter(r => !r.rule)
  return [
    '## Findings',
    '',
    'Every agent review finding of the window, by its reviewer and outcome.',
    '',
    '| Reviewer | Findings | Fixed | Disputed | Ignored |',
    '| --- | --- | --- | --- | --- |',
    ...byReviewer(rows).map(
      r =>
        `| ${r.reviewer} | ${r.findings} | ${r.fixed} | ${r.disputed} | ${r.ignored} |`
    ),
    '',
    ...(noRule.length === 0
      ? []
      : [
          'The findings that cite no rule, such as a defect, by reviewer and category. They open no proposal.',
          '',
          '| Reviewer | Category | Findings | Fixed | Disputed | Ignored |',
          '| --- | --- | --- | --- | --- | --- |',
          ...noRule.map(
            r =>
              `| ${r.reviewer} | ${r.category} | ${r.findings} | ${r.fixed} | ${r.disputed} | ${r.ignored} |`
          ),
          '',
        ]),
  ].join('\n')
}
