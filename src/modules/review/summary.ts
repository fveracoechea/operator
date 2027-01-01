import type {
  ChecksNotPassedVerdict,
  Published,
  ReviewDraft,
  ReviewEvent,
  RoundPublished,
  StopReason,
} from './schemas.ts'

import {Match} from 'effect'

export interface DraftSummaryInput {
  readonly name: string
  readonly draft: ReviewDraft
}

export interface StopSummaryInput {
  readonly name: string
  readonly reason: StopReason
}

export interface PublishedSummaryInput {
  readonly name: string
  readonly published: Published
}

export interface RoundSummaryInput {
  readonly name: string
  readonly published: RoundPublished
}

const VERDICTS = {
  APPROVE: 'approves',
  REQUEST_CHANGES: 'requests changes',
  COMMENT: 'only comments',
} satisfies Record<ReviewEvent, string>

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function quoted(names: readonly string[]) {
  return names.map(name => `"${name}"`).join(', ')
}

function survivorsOf(draft: ReviewDraft) {
  return draft.survivors > 0
    ? `, and ${plural(draft.survivors, 'mutation survivor')}`
    : ''
}

/** The counts and the verdict of a draft. */
export function draftSummary(input: DraftSummaryInput) {
  const {name, draft} = input
  const blockers = draft.comments.filter(({tier}) => tier === 'blocker').length
  const nice = draft.comments.length - blockers
  return `${name} found ${plural(blockers, 'blocker')} and ${plural(nice, 'nice to have')} from ${draft.completed} of ${draft.planned} Reviewers${survivorsOf(draft)}, so the draft ${VERDICTS[draft.event]}.`
}

function checksReason(checks: ChecksNotPassedVerdict) {
  return Match.valueTags(checks, {
    Failed: ({check, conclusion}) =>
      `the check "${check}" ended ${conclusion} on the head commit`,
    TimedOut: ({pending}) =>
      `${quoted(pending)} still ran on the head commit after 20 minutes`,
    Missing: ({names}) =>
      `no ${names.length === 0 ? 'lint, format or typecheck' : quoted(names)} check appeared on the head commit within 2 minutes. Name the checks to wait for in quality-checks, as GitHub lists them, or set wait-for-checks: false`,
  })
}

type GateFailure = Extract<StopReason, {readonly _tag: 'GateFailed'}>

function gateFailure(reason: GateFailure) {
  const {
    command,
    commandIndex,
    exitCode,
    cwd,
    head,
    base,
    timedOut,
    started,
    diagnostics,
    diagnosticsUnavailable,
    truncated,
  } = reason
  const detail = reason.detail ?? timedOut
  const failed =
    started === false
      ? `Bash could not start the gate command \`${command}\`.`
      : `the gate command \`${command}\` exited with ${exitCode}.`
  const mergeBase =
    base === undefined ? 'the merge-base' : `the merge-base \`${base}\``
  const reviewedHead =
    head === undefined ? 'the reviewed head' : `the reviewed head \`${head}\``
  const entry = commandIndex === undefined ? '' : `entry ${commandIndex} of `
  const reproduce =
    cwd === undefined
      ? ''
      : ` The command came from ${entry}\`gate.commands\` in \`.github/agent-review.json\` at ${mergeBase}. To reproduce, run that entry from the gate working directory ${Bun.inspect(cwd)} in the project’s intended environment. If the gate used a temporary worktree, recreate it at ${reviewedHead}.`
  const evidence =
    diagnostics === undefined
      ? diagnosticsUnavailable === true
        ? ' The private diagnostics artifact could not be saved.'
        : ''
      : ` Bounded stdout and stderr excerpts: ${Bun.inspect(diagnostics)}.`
  const truncation =
    truncated === true && diagnostics !== undefined
      ? ' The captured diagnostics were truncated.'
      : ''
  return `${failed}${detail === undefined ? '' : ` ${detail}`}${reproduce}${truncation}${evidence}`
}

/** Why a run stopped before any Reviewer. */
export function stopSummary(input: StopSummaryInput) {
  const before = `${input.name} stopped before any Reviewer`
  return Match.valueTags(input.reason, {
    NoGateCommands: () =>
      `${before}, since .github/agent-review.json at the base sets no gate.commands.`,
    GateFailed: reason => `${before}, since ${gateFailure(reason)}`,
    ChecksNotPassed: ({checks}) => `${before}, since ${checksReason(checks)}.`,
    NoChanges: ({base}) =>
      `${before}, since the working tree changes no file against ${base}.`,
    RoundLimit: ({round}) =>
      `${before}, since Round ${round} reached the Round limit with a blocker open, so a person takes over.`,
  })
}

/** What a run posted, and why it went out as a comment on an own pull request. */
export function publishedSummary(input: PublishedSummaryInput) {
  const {name, published} = input
  const {event, intended, comments, url, ownPullRequest} = published
  const how = ownPullRequest
    ? `a review that only comments, since GitHub lets no author approve or request changes on their own pull request (it ${VERDICTS[intended]})`
    : `a review that ${VERDICTS[event]}`
  return `${name} posted ${how}, with ${plural(comments, 'inline comment')}: ${url}`
}

/**
 * What a Round posted as the bot, and whether it failed the run: a refusal,
 * a Reviewer that did not complete, or a write GitHub refused.
 */
export function roundSummary(input: RoundSummaryInput) {
  const {name, published} = input
  return Match.valueTags(published, {
    Posted: ({
      round,
      event,
      url,
      comments,
      replies,
      resolved,
      incomplete,
      failures,
    }) => ({
      summary: `${name} posted Round ${round} as a review that ${VERDICTS[event]}, with ${plural(comments, 'inline comment')}, ${plural(replies, 'reply')} and ${plural(resolved, 'resolved thread')}: ${url}`,
      problems: [
        ...(incomplete === 0
          ? []
          : [`${plural(incomplete, 'Reviewer')} did not complete.`]),
        ...failures,
      ],
    }),
    Refused: ({message}) => ({
      summary: `${name} posted a refusal and no Round. ${message}`,
      problems: [message],
    }),
    AlreadyPosted: ({round}) => ({
      summary: `${name} posted nothing, since ${round === undefined ? 'its refusal' : `Round ${round}`} is already on the pull request.`,
      problems: [],
    }),
  })
}
