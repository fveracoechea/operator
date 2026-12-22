import type {GitHubError, PullActivity} from '../../src/modules/github/main.ts'
import type {LedgerPull, Proposal} from './ledger.ts'

import {Effect, Option, Schedule} from 'effect'

import {GitHub} from '../../src/modules/github/main.ts'
import {countsOf, proposalText} from './ledger.ts'
import {sameLogin} from './outcomes.ts'

/** The most results GitHub's search gives for one query, over all its pages. */
const SEARCH_LIMIT = 1000

const MAX_PAGES = SEARCH_LIMIT / GitHub.SEARCH_PAGE

/** GitHub asks a client it rate limits to wait a minute or more. */
const RATE_LIMIT_RETRIES = 3

/** The folder `gh` runs in, which every call names its repository from. */
const CWD = '.'

function warningsOf(pull: PullActivity) {
  const {url, cut} = pull
  return [
    ...(cut.threads === undefined
      ? []
      : [
          `${url} has more than ${cut.threads} review threads, and the ledger counts the first ${cut.threads}.`,
        ]),
    ...(cut.comments === undefined
      ? []
      : [
          `A thread of ${url} has more than ${cut.comments} comments, and the ledger reads the first ${cut.comments}.`,
        ]),
    ...(cut.reviews === undefined
      ? []
      : [
          `${url} has more than ${cut.reviews} reviews, and the ledger reads the first ${cut.reviews}.`,
        ]),
    ...(cut.labels === undefined
      ? []
      : [
          `${url} had a label added more than ${cut.labels} times, and the ledger reads the first ${cut.labels}.`,
        ]),
  ]
}

function pullOf(repo: string, pull: PullActivity): LedgerPull {
  return {
    repo,
    url: pull.url,
    author: pull.author,
    merged: pull.merged,
    closed: pull.closed,
    reviews: pull.reviews.map(review => ({...review})),
    labeled: [...pull.labeled],
    threads: pull.threads.map(thread => ({
      ...thread,
      comments: thread.comments.map(comment => ({...comment})),
    })),
  }
}

export interface ReadPullsInput {
  readonly repo: string
  readonly since: string
}

/**
 * Every pull request of a repository updated since a date, with its threads,
 * and a warning for each read that a GitHub page limit cut short.
 */
export const readPulls = Effect.fn('ReviewLedger.readPulls')(function* (
  input: ReadPullsInput
) {
  const {repo, since} = input
  const pulls: LedgerPull[] = []
  const warnings: string[] = []
  let after: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const search = yield* GitHub.searchPulls({
      cwd: CWD,
      repo,
      since,
      ...(after === undefined ? {} : {after}),
    }).pipe(
      Effect.retry({
        while: error => error.reason === 'rate-limited',
        times: RATE_LIMIT_RETRIES,
        schedule: Schedule.exponential('1 minute'),
      })
    )
    if (page === 0 && search.total > SEARCH_LIMIT)
      warnings.push(
        `${repo} has ${search.total} pull requests in the window, and GitHub's search gives the ledger the first ${SEARCH_LIMIT}.`
      )
    for (const pull of search.pulls) {
      warnings.push(...warningsOf(pull))
      pulls.push(pullOf(repo, pull))
    }
    if (search.next === undefined) break
    after = search.next
  }
  return {pulls, warnings}
})

/** An answer that is `None` when GitHub has no such thing. */
function found<A, R>(read: Effect.Effect<A, GitHubError, R>) {
  return read.pipe(
    Effect.map(Option.some),
    Effect.catchIf(
      error => error.reason === 'not-found',
      () => Effect.succeedNone
    )
  )
}

export interface Publish {
  readonly repo: string
  readonly jobLogin: string
  readonly date: string
  readonly since: string
  readonly runUrl: string
}

export interface PublishInput extends Publish {
  readonly proposal: Proposal
}

/** What publishing one proposal did, with the pull request it touched. */
export interface Published {
  readonly action: 'opened' | 'updated' | 'commented' | 'skipped'
  readonly url?: string
}

const DIR = 'docs/review-ledger'

/**
 * Opens or updates the pull request of one proposal, where a branch that holds
 * a commit by anyone else keeps its commits and gets the new counts as a
 * comment, and a proposal closed inside the window is left alone.
 *
 * @see tooling/README.md, section `review-ledger/github.ts`
 */
export const publishProposal = Effect.fn('ReviewLedger.publishProposal')(
  function* (input: PublishInput) {
    const {proposal, repo, jobLogin, date, since, runUrl} = input
    const branch = `review-ledger/${proposal.slug}`
    const path = `${DIR}/${proposal.slug}.md`
    const title = `docs(review-ledger): ${proposal.kind === 'lint' ? 'a lint rule' : 'a rewrite'} for "${proposal.record.label}"`
    const text = proposalText(proposal, date)
    const body = `${text}\nOpened by the weekly review ledger job: ${runUrl}\n`

    const at = {cwd: CWD, repo, branch}
    const main = yield* GitHub.branchHead({cwd: CWD, repo, branch: 'main'})
    const existing = yield* found(GitHub.branchHead(at))
    const pulls = yield* GitHub.branchPulls(at)
    const open = pulls.find(p => p.open)
    const decided = pulls.find(
      p => p.closedAt !== undefined && p.closedAt.slice(0, 10) >= since
    )
    if (!open && decided)
      return {action: 'skipped', url: decided.url} satisfies Published

    if (Option.isSome(existing)) {
      const authors = yield* GitHub.branchAuthors({...at, base: 'main'})
      const foreign = authors.some(author => !sameLogin(author, jobLogin))
      if (foreign) {
        if (!open) return {action: 'skipped'} satisfies Published
        yield* GitHub.commentOnPull({
          cwd: CWD,
          repo,
          number: open.number,
          body: `The review ledger counted again on ${date}. The branch holds a commit that this job did not make, so the job leaves the branch as it is.\n\n${countsOf(proposal)}\n\n${runUrl}\n`,
        })
        return {action: 'commented', url: open.url} satisfies Published
      }
      yield* GitHub.resetBranch({...at, sha: main})
    } else {
      yield* GitHub.createBranch({...at, sha: main})
    }

    const file = yield* found(GitHub.fileBlob({...at, path}))
    yield* GitHub.writeFile({
      ...at,
      path,
      message: title,
      text,
      ...(Option.isSome(file) ? {replaces: file.value} : {}),
    })

    if (open) {
      yield* GitHub.editPull({cwd: CWD, repo, number: open.number, body})
      return {action: 'updated', url: open.url} satisfies Published
    }
    const url = yield* GitHub.openPull({...at, base: 'main', title, body})
    return {action: 'opened', url} satisfies Published
  }
)
