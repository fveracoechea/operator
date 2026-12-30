import type {
  IncompleteReviewer,
  Mutation,
  ReviewComment,
  ReviewDraft,
  ReviewEvent,
  RosterId,
  Verified,
  VerifiedFinding,
} from './schemas.ts'

import {Markdown} from '../../lib/markdown.ts'
import {mutationRow} from './mutation-row.ts'
import {isOptIn, rankOf} from './roster.ts'

export interface ConcludeInput {
  readonly verified: readonly Verified[]
  readonly incomplete: readonly IncompleteReviewer[]
  readonly mutation?: Mutation
}

export interface CountInput {
  readonly n: number
  readonly one: string
}

interface EventInput {
  readonly advisory?: boolean
  readonly blockers: number
  readonly incomplete: number
  readonly survivors: number
  readonly incompleteShards: number
}

export interface TitledInput {
  readonly title: string
  readonly lines: readonly string[]
}

/** Blockers first, then by the roster's order, file and line. */
export function byRank(a: VerifiedFinding, b: VerifiedFinding) {
  const tiers = Number(b.tier === 'blocker') - Number(a.tier === 'blocker')
  if (tiers !== 0) return tiers
  const reviewers = rankOf(a.reviewer) - rankOf(b.reviewer)
  if (reviewers !== 0) return reviewers
  const files = a.file.localeCompare(b.file)
  return files === 0 ? a.line - b.line : files
}

export const ICON = {
  APPROVE: '✅ Approve',
  REQUEST_CHANGES: '🛑 Changes requested',
  COMMENT: '💬 Comment',
  blocker: '❌',
  'nice-to-have': '💡',
}

/** "review-frontend-quality" reads as "Frontend Quality". */
export function reviewerName(reviewer: RosterId) {
  return reviewer
    .replace(/^review-/u, '')
    .split('-')
    .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ')
}

export function count(input: CountInput) {
  const {n, one} = input
  return `${n} ${one}${n === 1 ? '' : 's'}`
}

const FENCED_VISUALS: Readonly<Record<string, string>> = {
  diff: 'diff',
  mermaid: 'mermaid',
}

function extension(file: string) {
  return /\.(\w+)$/u.exec(file)?.[1] ?? ''
}

function fixOf(finding: VerifiedFinding) {
  const {fix} = finding
  if (fix === undefined) return []
  if (fix.kind === 'prose') return [`**Fix:** ${Markdown.plain(fix.text)}`]
  return [
    '**Fix**, as an example:',
    '',
    Markdown.fence({
      body: fix.code,
      language: fix.language === '' ? extension(finding.file) : fix.language,
    }),
  ]
}

function visualOf(finding: VerifiedFinding) {
  const {visual} = finding
  if (visual === undefined) return []
  if (visual.kind === 'snippet')
    return [
      Markdown.fence({
        body: finding.anchor.join('\n'),
        language: extension(finding.file),
      }),
    ]
  return [
    Markdown.fence({
      body: visual.body,
      language: FENCED_VISUALS[visual.kind] ?? 'text',
    }),
  ]
}

/**
 * A suggestion block that replaces the finding's lines, where an empty block
 * deletes them; it is built by hand, since a fenced empty body leaves a blank
 * line.
 */
function suggestionOf(finding: VerifiedFinding) {
  const {suggestion} = finding
  if (suggestion === undefined) return []
  const body = suggestion.join('\n')
  const ticks = '`'.repeat(
    Math.max(3, ...[...body.matchAll(/`+/gu)].map(([run]) => run.length + 1))
  )
  return [
    `${ticks}suggestion`,
    ...(suggestion.length === 0 ? [] : [body]),
    ticks,
  ]
}

/** One finding's comment, with every piece of model prose escaped. */
function commentBody(finding: VerifiedFinding) {
  const rule =
    finding.rule === undefined
      ? []
      : [
          `**Rule:** ${Markdown.plain(finding.rule.label)}${finding.rule.path === undefined ? '' : ` in ${Markdown.code(finding.rule.path)}`}`,
        ]
  const reasoning =
    finding.reasoning === undefined
      ? []
      : [
          '<details><summary>Reasoning</summary>',
          '',
          Markdown.plain(finding.reasoning),
          '',
          '</details>',
        ]
  const sections = [
    `${ICON[finding.tier]} **${Markdown.plain(finding.title)}**`,
    Markdown.plain(finding.problem),
    suggestionOf(finding).join('\n'),
    visualOf(finding).join('\n'),
    fixOf(finding).join('\n'),
    rule.join('\n'),
    reasoning.join('\n'),
    `${reviewerName(finding.reviewer)} · ${Markdown.code(finding.category)}${finding.moved === true ? ' · moved to the nearest reviewed line' : ''}`,
  ]
  return sections.filter(section => section !== '').join('\n\n')
}

export function commentOf(finding: VerifiedFinding): ReviewComment {
  const end = finding.endLine ?? finding.line
  return {
    path: finding.file,
    line: end,
    ...(end > finding.line ? {startLine: finding.line} : {}),
    title: finding.title,
    body: commentBody(finding),
    fingerprint: finding.fingerprint,
    reviewer: finding.reviewer,
    tier: finding.tier,
  }
}

/**
 * `REQUEST_CHANGES` with a blocker or a mutation survivor, `COMMENT` when a
 * Reviewer or a mutation testing shard did not complete, since either may hide
 * one, and `APPROVE` otherwise.
 */
export function eventOf(input: EventInput): ReviewEvent {
  const {blockers, incomplete, survivors, incompleteShards} = input
  if (blockers > 0 || (input.advisory !== true && survivors > 0))
    return 'REQUEST_CHANGES'
  return incomplete > 0 || incompleteShards > 0 ? 'COMMENT' : 'APPROVE'
}

function survivorsOf(n: number) {
  return n === 0 ? '' : `, and ${count({n, one: 'mutation survivor'})} to kill`
}

function listed(comments: readonly ReviewComment[]) {
  return comments.map(
    comment =>
      `- ${ICON[comment.tier]} **${Markdown.plain(comment.title)}** in ${Markdown.code(commentPlace(comment))} (${reviewerName(comment.reviewer)})`
  )
}

export function titled(input: TitledInput) {
  return input.lines.length === 0
    ? []
    : ['', `### ${input.title}`, '', ...input.lines]
}

export function adrLines(verified: readonly Verified[]) {
  return verified.flatMap(({reviewer, adrChecks}) =>
    adrChecks.map(({adr, verdict, reason}) => {
      const found = verdict === 'missing' ? 'not checked' : verdict
      const why = reason === undefined ? '' : `, ${Markdown.plain(reason)}`
      return `- ${Markdown.code(adr)} (${reviewerName(reviewer)}): ${found}${why}`
    })
  )
}

export function droppedLines(verified: readonly Verified[]) {
  return verified.flatMap(({reviewer, outOfScope, unanchored, skipped}) => [
    ...(skipped === undefined
      ? []
      : [
          `- ${reviewerName(reviewer)}: ${count({n: skipped, one: 'deletion'})} it could not apply as comments only`,
        ]),
    ...(outOfScope === 0
      ? []
      : [
          `- ${reviewerName(reviewer)}: ${count({n: outOfScope, one: 'nice to have'})} off the reviewed lines`,
        ]),
    ...unanchored.map(
      ({title, file}) =>
        `- ${reviewerName(reviewer)}: a blocker in ${Markdown.code(file)} with no reviewed line, **${Markdown.plain(title)}**`
    ),
  ])
}

export interface BodyInput {
  readonly advisory?: boolean
  readonly event: ReviewEvent
  readonly comments: readonly ReviewComment[]
  readonly completed: number
  readonly planned: number
  readonly survivors: number
  readonly notes: string
}

/**
 * A Review's body: the verdict, the counts, the comments listed by tier, and
 * the notes no comment carries.
 */
export function bodyOf(input: BodyInput) {
  const {event, comments, completed, planned, survivors, notes} = input
  const blockers = comments.filter(({tier}) => tier === 'blocker')
  const nice = comments.filter(({tier}) => tier === 'nice-to-have')
  return [
    `## ${ICON[event]}`,
    '',
    `${count({n: blockers.length, one: 'blocker'})} and ${count({n: nice.length, one: 'nice to have'})} from ${completed} of ${planned} Reviewers${input.advisory === true ? '' : survivorsOf(survivors)}.`,
    ...titled({title: 'Blockers', lines: listed(blockers)}),
    ...titled({title: 'Nice to haves', lines: listed(nice)}),
    ...(notes === '' ? [] : [notes]),
  ].join('\n')
}

/**
 * Turns the verified findings into one Review: an event from the blockers and
 * the Reviewers that did not complete, where an opt-in Reviewer never holds
 * it, one inline comment per finding, notes
 * on what no comment carries, and a body that summarises them.
 */
export function concludeReview(input: ConcludeInput): ReviewDraft {
  const {verified, incomplete, mutation} = input
  const comments = verified
    .flatMap(({findings}) => findings)
    .toSorted(byRank)
    .map(finding => commentOf(finding))
  const survivors = mutation?.survivors.length ?? 0
  const policy = mutation?.advisory === true ? {advisory: true} : {}
  const incompleteShards = mutation?.incomplete.length ?? 0
  const optInIncomplete = incomplete.filter(({reviewer}) =>
    isOptIn(reviewer)
  ).length
  const event = eventOf({
    ...policy,
    blockers: comments.filter(({tier}) => tier === 'blocker').length,
    incomplete: incomplete.length - optInIncomplete,
    survivors,
    incompleteShards,
  })
  const completed = verified.length
  const planned = verified.length + incomplete.length
  const notes = [
    ...titled({
      title: 'Reviewers that did not complete',
      lines: incomplete.map(
        ({reviewer, reason}) =>
          `- ${reviewerName(reviewer)}: ${Markdown.plain(reason)}`
      ),
    }),
    ...(mutation === undefined ? [] : mutationRow(mutation)),
    ...titled({title: 'ADRs', lines: adrLines(verified)}),
    ...titled({title: 'Not posted', lines: droppedLines(verified)}),
  ].join('\n')
  return {
    ...policy,
    event,
    completed,
    planned,
    optInIncomplete,
    survivors,
    incompleteShards,
    notes,
    body: bodyOf({
      ...policy,
      event,
      comments,
      completed,
      planned,
      survivors,
      notes,
    }),
    comments,
  }
}

function commentPlace(comment: ReviewComment) {
  return comment.startLine === undefined
    ? `${comment.path}:${comment.line}`
    : `${comment.path}:${comment.startLine}-${comment.line}`
}

/** A draft as the `review.md` a developer reads before approving it. */
export function draftMarkdown(draft: ReviewDraft) {
  const comments = draft.comments.flatMap(comment => [
    '',
    `### ${Markdown.code(commentPlace(comment))}`,
    '',
    comment.body,
  ])
  return [
    draft.body,
    ...(comments.length === 0 ? [] : ['', '## Inline comments', ...comments]),
    '',
  ].join('\n')
}
