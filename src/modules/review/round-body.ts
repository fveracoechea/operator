import type {Sha} from '../git/main.ts'
import type {RoundEffect} from './machine.ts'
import type {Found, Merged} from './new-findings.ts'
import type {
  Escalated,
  IncompleteReviewer,
  Mutation,
  RosterId,
  RoundThread,
  RoundVerdict,
  Verified,
} from './schemas.ts'

import {Match, Schema} from 'effect'

import {Markdown} from '../../lib/markdown.ts'
import {
  adrLines,
  count,
  droppedLines,
  ICON,
  reviewerName,
  titled,
} from './conclude.ts'
import {NEEDS_HUMAN} from './machine.ts'
import {mutationRow} from './mutation-row.ts'
import {COMMENT_CATEGORIES} from './roster.ts'
import {RosterId as Reviewers} from './schemas.ts'

/** A Round posts every blocker, and caps the nice to haves and the gaps. */
export const LIMITS = {nice: 10, gaps: 3}

const HOLD_REASON = {
  failed: 'a Reviewer did not complete',
  mutation: 'mutation testing did not complete',
  labelled: `it has ${Markdown.code(NEEDS_HUMAN)}`,
  moved: 'the pull request moved while this Round ran',
  approval: 'approval is off',
  author: 'its author is not on the approval list',
} as const

/** GitHub rejects a review body past 65,536 characters. */
const BODY_LIMIT = 65_000

const CUT_NOTE =
  '_The rest of this Round is cut, since GitHub takes no longer review body._'

interface CappedInput {
  readonly text: string
  readonly marker: string
}

/**
 * The body with its marker last, cut at a line end when it would run past
 * GitHub's limit, so the Round still posts and a later Round reads its marker.
 */
function capped(input: CappedInput) {
  const {text, marker} = input
  const tail = `\n\n${marker}`
  if (text.length + tail.length <= BODY_LIMIT) return `${text}${tail}`
  const room = BODY_LIMIT - tail.length - CUT_NOTE.length - 2
  const kept = text.slice(0, Math.max(0, text.lastIndexOf('\n', room)))
  return `${kept}\n\n${CUT_NOTE}${tail}`
}

interface VerdictLineInput {
  readonly verdict: RoundVerdict
  readonly blockers: number
  readonly survivors: number
  readonly team: string | undefined
  readonly asked: boolean
}

function verdictLine(input: VerdictLineInput) {
  const {verdict, blockers, survivors, team, asked} = input
  return Match.valueTags(verdict, {
    Approved: () => `${ICON.APPROVE}. No blocker is open.`,
    Changes: () =>
      `${ICON.REQUEST_CHANGES}. ${count({n: blockers, one: 'blocker'})} to fix${survivors === 0 ? '' : `, and ${count({n: survivors, one: 'mutation survivor'})} to kill`}.`,
    Person: () =>
      `🙋 A person reviews this pull request.${team !== undefined && asked ? ` @${team}, please review it.` : ''}`,
    Comment: ({hold}) =>
      `${ICON.COMMENT}. The bot does not approve this pull request, because ${HOLD_REASON[hold]}.`,
  })
}

function escalationLine(escalation: Escalated) {
  return escalation._tag === 'Triggered'
    ? `- This pull request ${Markdown.plain(escalation.reason)}, ${Markdown.code(escalation.path)}.`
    : `- [${Markdown.plain(escalation.title)}](${escalation.url}): a strong breach of ${escalation.escalation} still stands.`
}

interface Row {
  readonly title: string
  readonly file: string
  readonly line: number
  readonly reviewers: readonly RosterId[] | readonly string[]
  readonly url?: string
}

function rowOf(finding: Merged): Row {
  return {
    title: finding.title,
    file: finding.file,
    line: finding.line,
    reviewers: [finding.reviewer, ...finding.alsoBy],
  }
}

function threadRow(thread: RoundThread): Row {
  return {
    title: thread.title,
    file: thread.file,
    line: thread.line,
    reviewers: [thread.reviewer],
    url: thread.url,
  }
}

const isReviewer = Schema.is(Reviewers)

function nameOf(reviewer: string) {
  return isReviewer(reviewer) ? reviewerName(reviewer) : reviewer
}

function bullet(row: Row) {
  const title =
    row.url === undefined
      ? `**${Markdown.plain(row.title)}**`
      : `[${Markdown.plain(row.title)}](${row.url})`
  return `- ${title} in ${Markdown.code(`${row.file}:${row.line}`)}, ${row.reviewers.map(reviewer => nameOf(reviewer)).join(', ')}`
}

const ANSWER_HELP = [
  '',
  '<details><summary>How to answer a blocker</summary>',
  '',
  'To answer a blocker, reply in its thread and end the reply with `<!-- agent-review:answer fixed <commit> -->`, `<!-- agent-review:answer disputed -->` or `<!-- agent-review:answer answered -->`.',
  'Push your fix to start the next Round.',
  '',
  '</details>',
]

export interface BodyInput {
  readonly round: number
  readonly head: Sha
  readonly verdict: RoundVerdict
  readonly effects: readonly RoundEffect[]
  readonly stopped: boolean
  readonly team: string | undefined
  readonly moved: Sha | undefined
  readonly found: Found
  readonly carried: readonly RoundThread[]
  readonly unjudged: number
  readonly verified: readonly Verified[]
  readonly incomplete: readonly IncompleteReviewer[]
  readonly skipped: readonly RosterId[]
  readonly escalations: readonly Escalated[]
  readonly survivors: number
  readonly mutation: Mutation | undefined
  readonly marker: string
}

function notPosted(input: BodyInput) {
  const {found, verified} = input
  const lines = [
    ...(found.overNice === 0
      ? []
      : [
          `- ${count({n: found.overNice, one: 'nice to have'})} over the limit of ${LIMITS.nice}`,
        ]),
    ...(found.overGaps === 0
      ? []
      : [
          `- ${count({n: found.overGaps, one: 'design system gap'})} over the limit of ${LIMITS.gaps}`,
        ]),
    ...(found.duplicates === 0
      ? []
      : [
          `- ${count({n: found.duplicates, one: 'duplicate'})} merged into another finding`,
        ]),
    ...(found.again === 0
      ? []
      : [
          `- ${count({n: found.again, one: 'finding'})} reported again after the bot resolved ${found.again === 1 ? 'its thread' : 'their threads'}`,
        ]),
    ...verified.flatMap(({reviewer, earlier}) =>
      earlier === undefined
        ? []
        : [
            `- ${reviewerName(reviewer)}: ${count({n: earlier, one: 'finding'})} on lines an earlier Round already reviewed`,
          ]
    ),
    ...droppedLines(verified),
  ]
  return titled({title: 'Not posted', lines})
}

/**
 * Comment Sicko's findings as counts, since each one is a suggestion or a flag
 * in its own thread and a pull request may get many.
 */
function commentLines(comments: Found['comments']) {
  const deletions = comments.filter(
    ({category}) => category === COMMENT_CATEGORIES.deletion
  ).length
  const flags = comments.length - deletions
  if (comments.length === 0) return []
  return titled({
    title: '🧹 Comments',
    lines: [
      `Comment Sicko suggests deleting ${count({n: deletions, one: 'comment'})} and flags ${count({n: flags, one: 'symbol'})} to reshape, each in its own thread. None of them blocks this pull request.`,
    ],
  })
}

export function roundBody(input: BodyInput) {
  const {verdict, effects, found, carried} = input
  const asked = effects.some(({_tag}) => _tag === 'RequestReview')
  const unlabelled = effects.some(({_tag}) => _tag === 'Unlabel')
  const blockers = [
    ...found.blockers.map(finding => rowOf(finding)),
    ...carried.map(thread => threadRow(thread)),
  ]
  const nice = [...found.nice, ...found.gaps].map(finding => rowOf(finding))
  const text = [
    `## Round ${input.round}`,
    '',
    verdictLine({
      verdict,
      blockers: blockers.length,
      survivors: input.survivors,
      team: input.team,
      asked,
    }),
    ...(unlabelled
      ? [
          '',
          `The bot removed the ${Markdown.code(NEEDS_HUMAN)} it added, since the reason it asked a person cleared.`,
        ]
      : []),
    ...(input.escalations.length === 0
      ? []
      : [
          '',
          ...input.escalations.map(escalation => escalationLine(escalation)),
        ]),
    ...(input.moved === undefined
      ? []
      : [
          '',
          `The pull request moved to ${Markdown.code(input.moved.slice(0, 7))} while this Round ran, so the bot does not approve it. The push that moved it starts a Round on the new commits.`,
        ]),
    ...(input.stopped
      ? [
          '',
          `Round ${input.round} still has blockers, so the Rounds stop here. No Round runs after this one, also when a person removes ${Markdown.code(NEEDS_HUMAN)}, so a person approves this pull request.`,
        ]
      : []),
    ...titled({
      title: 'Reviewers that did not complete',
      lines: input.incomplete.map(
        ({reviewer, reason}) =>
          `- ${reviewerName(reviewer)}: ${Markdown.plain(reason)}`
      ),
    }),
    ...(input.skipped.length === 0
      ? []
      : [
          '',
          `${input.skipped.map(reviewer => reviewerName(reviewer)).join(', ')} did not run, since nothing changed in their lines and they have no open thread.`,
        ]),
    ...titled({
      title: `${ICON.blocker} Blockers`,
      lines: blockers.map(row => bullet(row)),
    }),
    ...(input.unjudged === 0
      ? []
      : [
          '',
          `The Reviewers gave no verdict on ${count({n: input.unjudged, one: 'open blocker'})} this Round, so they stay open as they were.`,
        ]),
    ...titled({
      title: `${ICON['nice-to-have']} Nice to haves`,
      lines: nice.map(row => bullet(row)),
    }),
    ...commentLines(found.comments),
    '',
    `Reviewed ${Markdown.code(input.head.slice(0, 7))}.`,
    ...(input.mutation === undefined ? [] : mutationRow(input.mutation)),
    ...titled({title: 'ADRs', lines: adrLines(input.verified)}),
    ...notPosted(input),
    ...(blockers.length > 0 && !input.stopped ? ANSWER_HELP : []),
  ].join('\n')
  return capped({text, marker: input.marker})
}
