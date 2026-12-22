import type {Answer, FakeGh} from '../../src/fixtures/github.ts'
import type {GhInput} from '../../src/modules/github/main.ts'
import type {FindingMarker} from '../../src/modules/review/main.ts'
import type {LedgerPull, LedgerThread} from './ledger.ts'

import {ConfigProvider, Effect} from 'effect'

import {fakeGh} from '../../src/fixtures/github.ts'
import {Sha} from '../../src/modules/git/main.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {FindingId, Review} from '../../src/modules/review/main.ts'

interface PlainFingerprint {
  fingerprint: string
}

function findingMarker(
  marker: Omit<FindingMarker, 'fingerprint'> & PlainFingerprint
) {
  return Effect.runSync(
    Review.findingMarker({
      ...marker,
      fingerprint: FindingId.make(marker.fingerprint),
    })
  )
}

export const BOT = 'terzo-frontend-automation[bot]'
export const OPINION =
  'https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case'
export function ADR(sha: string) {
  return `https://github.com/terzo-ai/cerebro/blob/${sha}/docs/adr/0004-errors.md`
}

interface FindingInput {
  escalation?: 'principle'
  label?: string
}

export function finding(url = OPINION, input: FindingInput = {}) {
  const {escalation, label = 'Ship the finished use case'} = input
  return {
    author: BOT,
    url: 'https://github.com/terzo-ai/cerebro/pull/1#discussion_r1',
    body: `**Blocker: Caller assembles the cart**\n\n${findingMarker({
      reviewer: 'review-architecture',
      fingerprint: 'aaaaaaaaaaaa',
      tier: 'blocker',
      title: 'Caller assembles the cart',
      rule: {kind: url === OPINION ? 'opinion' : 'adr', label, url},
      ...(escalation && {escalation}),
    })}`,
  }
}

/** A review by the bot, or by `author`, that holds Round `n`'s marker. */
export function round(
  n: number,
  at: string,
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' = 'CHANGES_REQUESTED',
  author = BOT
) {
  const marker = Effect.runSync(
    Review.roundMarker({
      round: n,
      commit: Sha.make('c'.repeat(40)),
      reviewers: {'review-architecture': 'findings'},
      openBlockers: state === 'APPROVED' ? 0 : 1,
    })
  )
  return {author, state, submittedAt: at, body: `Round ${n}\n\n${marker}`}
}

export function defect(category?: string) {
  return {
    author: BOT,
    url: 'https://github.com/terzo-ai/cerebro/pull/1#discussion_r1',
    body: `**Blocker: Retry loop never stops**\n\n${findingMarker({
      reviewer: 'review-correctness',
      fingerprint: 'bbbbbbbbbbbb',
      tier: 'blocker',
      title: 'Retry loop never stops',
      ...(category && {category}),
    })}`,
  }
}

export function answer(
  kind: 'fixed' | 'disputed' | 'answered',
  author = 'author'
) {
  return {
    author,
    url: 'https://github.com/terzo-ai/cerebro/pull/1#discussion_r2',
    body: `I changed it.\n<!-- agent-review:answer ${kind} -->`,
  }
}

export function thread(
  n: number,
  overrides: Partial<LedgerThread> = {}
): LedgerThread {
  return {
    url: `https://github.com/terzo-ai/cerebro/pull/${n}#discussion_r${n}`,
    resolved: true,
    resolvedBy: 'terzo-frontend-automation',
    comments: [finding(), answer('fixed')],
    ...overrides,
  }
}

export function pull(
  n: number,
  threads: LedgerThread[],
  overrides: Partial<LedgerPull> = {}
): LedgerPull {
  return {
    repo: 'terzo-ai/cerebro',
    url: `https://github.com/terzo-ai/cerebro/pull/${n}`,
    author: 'author',
    merged: true,
    closed: true,
    threads,
    reviews: [],
    labeled: [],
    ...overrides,
  }
}

/**
 * A login as GitHub's GraphQL API writes it, which the ledger reads, with no
 * `[bot]`.
 */
export function graphqlLogin(login: string) {
  return login.replace(/\[bot\]$/, '')
}

function loginOf(login: string) {
  if (login === '') return null
  const __typename = login.endsWith('[bot]') ? 'Bot' : 'User'
  return {__typename, login: graphqlLogin(login)}
}

/** A pull request as the ledger's GraphQL search lists it. */
export function searchNode(ledgerPull: LedgerPull) {
  return {
    url: ledgerPull.url,
    merged: ledgerPull.merged,
    closed: ledgerPull.closed,
    author: loginOf(ledgerPull.author),
    reviews: {
      pageInfo: {hasNextPage: false},
      nodes: ledgerPull.reviews.map(review => ({
        author: loginOf(review.author),
        state: review.state,
        submittedAt: review.submittedAt,
        body: review.body,
      })),
    },
    timelineItems: {
      pageInfo: {hasNextPage: false},
      nodes: ledgerPull.labeled.map(name => ({label: {name}})),
    },
    reviewThreads: {
      pageInfo: {hasNextPage: false},
      nodes: ledgerPull.threads.map(reviewThread => ({
        isResolved: reviewThread.resolved,
        resolvedBy:
          reviewThread.resolvedBy === undefined
            ? null
            : {login: reviewThread.resolvedBy},
        comments: {
          pageInfo: {hasNextPage: false},
          nodes: reviewThread.comments.map(comment => ({
            url: comment.url,
            body: comment.body,
            author: loginOf(comment.author),
          })),
        },
      })),
    },
  }
}

/** One page of the GraphQL search, with the pull requests or nodes it holds. */
export function searchAnswer(
  pulls: readonly (LedgerPull | ReturnType<typeof searchNode>)[],
  endCursor: string | null = null
) {
  return {
    data: {
      search: {
        issueCount: pulls.length,
        pageInfo: {hasNextPage: endCursor !== null, endCursor},
        nodes: pulls.map(p => ('repo' in p ? searchNode(p) : p)),
      },
    },
  }
}

/** A `gh` call as the ledger tests route it, by `graphql` or `METHOD path`. */
export function requestOf(input: GhInput) {
  const [, first = '', second = '', third = ''] = input.args
  if (first === 'graphql') return 'graphql'
  return first === '--method' ? `${second} ${third}` : `GET ${first}`
}

/** The `-F` variables of a GraphQL call. */
export function variablesOf(input: GhInput) {
  return Object.fromEntries(
    input.args.flatMap((arg, index) => {
      if (arg !== '-F') return []
      const field = input.args[index + 1] ?? ''
      const at = field.indexOf('=')
      return [[field.slice(0, at), field.slice(at + 1)]]
    })
  )
}

/** The JSON body a `gh` call sends on stdin. */
export function bodyOf(input: GhInput): unknown {
  return input.stdin === undefined ? undefined : JSON.parse(input.stdin)
}

export type Routes = Readonly<Record<string, (input: GhInput) => Answer>>

/**
 * A `gh` that answers each call by its route, and answers a call with no route
 * the way `gh` answers a 404, so no test reaches GitHub.
 */
export function ledgerGh(routes: Routes): FakeGh {
  return fakeGh(input =>
    Effect.succeed(
      routes[requestOf(input)]?.(input) ?? {
        exitCode: 1,
        stderr: 'gh: Not Found (HTTP 404)',
      }
    )
  )
}

/** Settings a weekly run takes from the workflow, which a test may override. */
export const SETTINGS = {
  LEDGER_REPOS: 'terzo-ai/cerebro',
  BOT_LOGIN: BOT,
  READ_TOKEN: 'read-token',
  WRITE_TOKEN: 'write-token',
  GITHUB_REPOSITORY: 'fveracoechea/operator',
  JOB_LOGIN: 'operator-cron[bot]',
  RUN_URL: 'https://run',
}

export interface LedgerSettingsInput {
  readonly gh: FakeGh
  readonly settings?: Readonly<Record<string, string | undefined>>
}

/** Runs the ledger with a fake `gh` and the workflow's settings. */
export function ledgerSettings(input: LedgerSettingsInput) {
  const {gh, settings = {}} = input
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(GitHub.Gh, gh.gh),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown(
          Object.fromEntries(
            Object.entries({...SETTINGS, ...settings}).filter(
              ([, value]) => value !== undefined
            )
          )
        )
      )
    )
}
