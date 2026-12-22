import type {LedgerPull, LedgerThread} from './ledger.ts'
import type {RuleLinks} from './rules.ts'

import {Option} from 'effect'

import {Review} from '../../src/modules/review/main.ts'

/** A login as GitHub's REST API writes it, with or without `[bot]`. */
export function sameLogin(a: string | undefined, b: string) {
  return a?.replace(/\[bot\]$/, '') === b.replace(/\[bot\]$/, '')
}

/**
 * The bot's finding that opens the thread, with where the rule it cites lives
 * when the ledger can place it.
 */
function findingOf(
  thread: LedgerThread,
  pull: LedgerPull,
  bot: string,
  links: RuleLinks
) {
  const [first] = thread.comments
  if (!first || first.author !== bot) return undefined
  const marker = Option.getOrUndefined(
    Review.readFindingMarker(first.body.trimEnd())
  )
  if (!marker) return undefined
  const link = marker.rule && links({rule: marker.rule, repo: pull.repo})
  const rule = marker.rule && link ? {...marker.rule, ...link} : undefined
  return {marker, rule}
}

/**
 * A person decided an escalation for the author when someone other than the
 * poster and the author resolved it after an answer that is not a fix, or the
 * pull request merged with it open.
 */
function decidedForAuthor(
  thread: LedgerThread,
  pull: LedgerPull,
  bot: string,
  last: string | undefined
) {
  const {resolved, resolvedBy} = thread
  const byPerson =
    resolved &&
    resolvedBy !== undefined &&
    !sameLogin(resolvedBy, bot) &&
    !sameLogin(resolvedBy, pull.author)
  return (
    (byPerson && last !== undefined && last !== 'fixed') ||
    (pull.merged && !resolved)
  )
}

/**
 * A fixed answer counts as a fix unless the poster replied after it that the
 * finding stays open and no later round resolved it, and a thread is ignored
 * when its pull request merged or closed with it open and the poster's last
 * comment got no answer and no reply from the author.
 *
 * @see tooling/README.md, section `review-ledger/outcomes.ts`
 */
export function outcomeOf(
  thread: LedgerThread,
  pull: LedgerPull,
  bot: string,
  links: RuleLinks
) {
  const found = findingOf(thread, pull, bot, links)
  if (!found) return undefined
  const replies = thread.comments.slice(1)
  const answers = replies.flatMap(c => {
    const answer = Option.getOrUndefined(Review.readAnswer(c.body))
    return answer ? [answer.kind] : []
  })
  const last = answers.at(-1)
  const lastAnswer = replies
    .map(c => Option.isSome(Review.readAnswer(c.body)))
    .lastIndexOf(true)
  const rejected = replies.slice(lastAnswer + 1).some(c => c.author === bot)
  const forAuthor =
    found.marker.escalation !== undefined &&
    last !== 'fixed' &&
    decidedForAuthor(thread, pull, bot, last)
  const lastWord = thread.comments.map(c => c.author === bot).lastIndexOf(true)
  const unanswered = !thread.comments
    .slice(lastWord + 1)
    .some(
      c => Option.isSome(Review.readAnswer(c.body)) || c.author === pull.author
    )
  const byPoster = thread.resolved && sameLogin(thread.resolvedBy, bot)
  const fixed =
    (byPoster && (last === 'fixed' || last === undefined)) ||
    (last === 'fixed' && !rejected)
  const disputed = last === 'disputed' || forAuthor
  return {
    ...found,
    fixed,
    disputed,
    forAuthor,
    ignored:
      !fixed && !disputed && pull.closed && !thread.resolved && unanswered,
  }
}
