import type {GhInput} from '../../src/modules/github/main.ts'
import type {Routes} from './fixture.ts'
import type {Proposal} from './ledger.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {
  bodyOf,
  ledgerGh,
  requestOf,
  searchAnswer,
  variablesOf,
} from './fixture.ts'
import {publishProposal, readPulls} from './github.ts'

const REPO = 'fveracoechea/operator'
const BRANCH = 'review-ledger/lint-architecture-ship-it'
const DOCUMENT = `PUT repos/${REPO}/contents/docs/review-ledger/lint-architecture-ship-it.md`
const JOB = 'operator-cron[bot]'
const MAIN = 'a'.repeat(40)

const PROPOSAL: Proposal = {
  kind: 'lint',
  slug: 'lint-architecture-ship-it',
  record: {
    key: 'fveracoechea/operator/skills/tooling/engineering-opinions/architecture.md#ship-it',
    kind: 'opinion',
    label: 'Ship it',
    url: 'https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-it',
    operator: true,
    fixed: [
      {
        pull: 'https://github.com/o/r/pull/1',
        thread: 'https://github.com/o/r/pull/1#discussion_r1',
      },
    ],
    disputed: [],
    forAuthor: 0,
  },
}

const PUBLISH = {
  repo: REPO,
  jobLogin: JOB,
  date: '2026-11-02',
  since: '2026-10-05',
  runUrl: 'https://run',
}

const REF: Routes = {
  [`GET repos/${REPO}/git/ref/heads/main`]: () => ({
    body: {object: {sha: MAIN}},
  }),
}
const PULLS = `GET repos/${REPO}/pulls?state=all&head=${encodeURIComponent(`fveracoechea:${BRANCH}`)}`
const OPEN: Routes = {
  [PULLS]: () => ({
    body: [
      {
        number: 9,
        html_url: 'https://github.com/fveracoechea/operator/pull/9',
        state: 'open',
        closed_at: null,
      },
    ],
  }),
}
const NONE_OPEN: Routes = {[PULLS]: () => ({body: []})}

function closedOn(day: string): Routes {
  return {
    [PULLS]: () => ({
      body: [
        {
          number: 8,
          html_url: 'https://github.com/fveracoechea/operator/pull/8',
          state: 'closed',
          closed_at: `${day}T10:00:00Z`,
        },
      ],
    }),
  }
}

function branchWith(...authors: string[]): Routes {
  return {
    [`GET repos/${REPO}/git/ref/heads/${BRANCH}`]: () => ({
      body: {object: {sha: 'b'.repeat(40)}},
    }),
    [`GET repos/${REPO}/compare/main...${BRANCH}`]: () => ({
      body: {commits: authors.map(login => ({author: {login}}))},
    }),
  }
}

const OPENED: Routes = {
  [`POST repos/${REPO}/git/refs`]: () => ({body: {}}),
  [DOCUMENT]: () => ({body: {}}),
  [`POST repos/${REPO}/pulls`]: () => ({
    body: {html_url: 'https://github.com/fveracoechea/operator/pull/10'},
  }),
}

function writes(calls: readonly GhInput[]) {
  return calls
    .map(call => requestOf(call))
    .filter(request => !request.startsWith('GET ') && request !== 'graphql')
}

function published(routes: Routes) {
  const gh = ledgerGh(routes)
  return Effect.gen(function* () {
    const result = yield* publishProposal({
      proposal: PROPOSAL,
      ...PUBLISH,
    }).pipe(Effect.provideService(GitHub.Gh, gh.gh))
    return {result, calls: gh.calls}
  })
}

describe('publish a proposal', () => {
  test('a new proposal gets a branch from main, its document, and a pull request', async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({...REF, ...NONE_OPEN, ...OPENED}),
    })
    expect(result).toEqual({
      action: 'opened',
      url: 'https://github.com/fveracoechea/operator/pull/10',
    })
    expect(writes(calls)).toEqual([
      `POST repos/${REPO}/git/refs`,
      DOCUMENT,
      `POST repos/${REPO}/pulls`,
    ])
    const [ref, document, pull] = calls.filter(
      call => !requestOf(call).startsWith('GET ')
    )
    expect(ref && bodyOf(ref)).toEqual({ref: `refs/heads/${BRANCH}`, sha: MAIN})
    const {content, branch} = (document && bodyOf(document)) as {
      content: string
      branch: string
    }
    expect(branch).toBe(BRANCH)
    expect(Buffer.from(content, 'base64').toString()).toContain(
      '- https://github.com/o/r/pull/1#discussion_r1'
    )
    expect(pull && bodyOf(pull)).toMatchObject({
      title: 'docs(review-ledger): a lint rule for "Ship it"',
      head: BRANCH,
      base: 'main',
    })
  })

  test("a branch with only the job's commits moves to main and its pull request gets the new counts", async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({
        ...REF,
        ...OPEN,
        ...branchWith(JOB, 'operator-cron'),
        [`PATCH repos/${REPO}/git/refs/heads/${BRANCH}`]: () => ({body: {}}),
        [`GET repos/${REPO}/contents/docs/review-ledger/lint-architecture-ship-it.md?ref=${encodeURIComponent(BRANCH)}`]:
          () => ({body: {sha: 'd'.repeat(40)}}),
        [DOCUMENT]: () => ({body: {}}),
        [`PATCH repos/${REPO}/pulls/9`]: () => ({body: {}}),
      }),
    })
    expect(result.action).toBe('updated')
    expect(writes(calls)).toEqual([
      `PATCH repos/${REPO}/git/refs/heads/${BRANCH}`,
      DOCUMENT,
      `PATCH repos/${REPO}/pulls/9`,
    ])
    const document = calls.find(call => requestOf(call) === DOCUMENT)
    expect(document && bodyOf(document)).toMatchObject({sha: 'd'.repeat(40)})
  })

  test('a branch with a commit by someone else keeps its commits, and its pull request gets a comment', async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({
        ...REF,
        ...OPEN,
        ...branchWith(JOB, 'a-teammate'),
        [`POST repos/${REPO}/issues/9/comments`]: () => ({body: {}}),
      }),
    })
    expect(result).toEqual({
      action: 'commented',
      url: 'https://github.com/fveracoechea/operator/pull/9',
    })
    expect(writes(calls)).toEqual([`POST repos/${REPO}/issues/9/comments`])
    const comment = calls.at(-1)
    expect(comment && bodyOf(comment)).toMatchObject({
      body: expect.stringContaining('| Fixed by the author | 1 | 1 |'),
    })
  })

  test('a branch with a commit by someone else and no open pull request is left alone', async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({...REF, ...NONE_OPEN, ...branchWith('a-teammate')}),
    })
    expect(result.action).toBe('skipped')
    expect(writes(calls)).toEqual([])
  })

  test('a failed write fails the publish with the request it made', async () => {
    const error = await EffectTest.run({
      effect: published({
        ...REF,
        ...NONE_OPEN,
        [`POST repos/${REPO}/git/refs`]: () => ({
          exitCode: 1,
          stderr: 'gh: Resource not accessible by integration (HTTP 403)',
        }),
      }).pipe(Effect.flip),
    })
    expect(error).toMatchObject({
      _tag: 'GitHub.GitHubError',
      reason: 'forbidden',
      request: `api POST repos/${REPO}/git/refs`,
    })
  })
})

describe('a proposal the team closed', () => {
  test('is left alone while the ledger window holds findings from before it closed', async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({
        ...REF,
        ...closedOn('2026-10-20'),
        ...branchWith(JOB),
      }),
    })
    expect(result).toEqual({
      action: 'skipped',
      url: 'https://github.com/fveracoechea/operator/pull/8',
    })
    expect(writes(calls)).toEqual([])
  })

  test('opens again once every finding in the window came after it closed', async () => {
    const {result, calls} = await EffectTest.run({
      effect: published({...REF, ...closedOn('2026-10-01'), ...OPENED}),
    })
    expect(result.action).toBe('opened')
    expect(writes(calls)).toContain(`POST repos/${REPO}/pulls`)
  })
})

function read(routes: Routes) {
  const gh = ledgerGh(routes)
  return Effect.gen(function* () {
    const result = yield* readPulls({repo: 'o/r', since: '2026-10-05'}).pipe(
      Effect.provideService(GitHub.Gh, gh.gh)
    )
    return {...result, calls: gh.calls}
  })
}

function threadNode(page: number) {
  return {
    isResolved: true,
    resolvedBy: {login: 'terzo-frontend-automation'},
    comments: {
      pageInfo: {hasNextPage: false},
      nodes: [
        {
          url: `https://github.com/o/r/pull/${page}#discussion_r1`,
          body: 'finding',
          author: {__typename: 'User', login: 'terzo-frontend-automation'},
        },
        {
          url: `https://github.com/o/r/pull/${page}#discussion_r2`,
          body: 'reply',
          author: null,
        },
      ],
    },
  }
}

function node(page: number, overrides: Record<string, unknown> = {}) {
  return {
    url: `https://github.com/o/r/pull/${page}`,
    merged: page === 1,
    closed: page === 1,
    author: {__typename: 'User', login: 'author'},
    reviews: {pageInfo: {hasNextPage: false}, nodes: []},
    timelineItems: {pageInfo: {hasNextPage: false}, nodes: []},
    reviewThreads: {pageInfo: {hasNextPage: false}, nodes: [threadNode(page)]},
    ...overrides,
  }
}

describe('read the pull requests', () => {
  test('every page of the search, with each thread and its comments', async () => {
    let page = 0
    const {pulls, warnings, calls} = await EffectTest.run({
      effect: read({
        graphql: () => {
          page += 1
          return {body: searchAnswer([node(page)], page === 1 ? 'c1' : null)}
        },
      }),
    })
    expect(warnings).toEqual([])
    expect(pulls.map(p => [p.url, p.merged, p.closed])).toEqual([
      ['https://github.com/o/r/pull/1', true, true],
      ['https://github.com/o/r/pull/2', false, false],
    ])
    expect(pulls[0]?.threads[0]).toEqual({
      url: 'https://github.com/o/r/pull/1#discussion_r1',
      resolved: true,
      resolvedBy: 'terzo-frontend-automation',
      comments: [
        {
          url: 'https://github.com/o/r/pull/1#discussion_r1',
          body: 'finding',
          author: 'terzo-frontend-automation',
        },
        {
          url: 'https://github.com/o/r/pull/1#discussion_r2',
          body: 'reply',
          author: '',
        },
      ],
    })
    expect(calls.map(call => variablesOf(call))).toEqual([
      {q: 'repo:o/r is:pr updated:>=2026-10-05'},
      {q: 'repo:o/r is:pr updated:>=2026-10-05', after: 'c1'},
    ])
  })

  test('an answer that is not the search fails the read with the request it made', async () => {
    const error = await EffectTest.run({
      effect: read({graphql: () => ({body: {data: null}})}).pipe(Effect.flip),
    })
    expect(error).toMatchObject({
      _tag: 'GitHub.GitHubError',
      reason: 'invalid-response',
      request: 'api graphql (search o/r)',
    })
  })
})

describe('read past a limit', () => {
  test('a pull request with more threads, or a thread with more comments, than one read holds is named', async () => {
    const {warnings} = await EffectTest.run({
      effect: read({
        graphql: () => ({
          body: searchAnswer([
            node(1, {
              reviews: {pageInfo: {hasNextPage: true}, nodes: []},
              reviewThreads: {
                pageInfo: {hasNextPage: true},
                nodes: [
                  {
                    isResolved: false,
                    resolvedBy: null,
                    comments: {pageInfo: {hasNextPage: true}, nodes: []},
                  },
                ],
              },
            }),
          ]),
        }),
      }),
    })
    expect(warnings).toEqual([
      'https://github.com/o/r/pull/1 has more than 100 review threads, and the ledger counts the first 100.',
      'A thread of https://github.com/o/r/pull/1 has more than 50 comments, and the ledger reads the first 50.',
      'https://github.com/o/r/pull/1 has more than 50 reviews, and the ledger reads the first 50.',
    ])
  })
})

describe('read the rounds of a pull request', () => {
  test('each submitted review with its state and time, and each label added on the timeline', async () => {
    const {pulls} = await EffectTest.run({
      effect: read({
        graphql: () => ({
          body: searchAnswer([
            node(1, {
              reviewThreads: {pageInfo: {hasNextPage: false}, nodes: []},
              reviews: {
                pageInfo: {hasNextPage: false},
                nodes: [
                  {
                    author: {
                      __typename: 'User',
                      login: 'terzo-frontend-automation',
                    },
                    state: 'APPROVED',
                    submittedAt: '2026-10-20T13:00:00Z',
                    body: 'round',
                  },
                  {
                    author: {
                      __typename: 'User',
                      login: 'terzo-frontend-automation',
                    },
                    state: 'PENDING',
                    submittedAt: null,
                    body: 'draft',
                  },
                ],
              },
              timelineItems: {
                pageInfo: {hasNextPage: false},
                nodes: [{label: {name: 'needs-human'}}, {label: null}, {}],
              },
            }),
          ]),
        }),
      }),
    })
    expect(pulls[0]?.reviews).toEqual([
      {
        author: 'terzo-frontend-automation',
        state: 'APPROVED',
        submittedAt: '2026-10-20T13:00:00Z',
        body: 'round',
      },
    ])
    expect(pulls[0]?.labeled).toEqual(['needs-human'])
  })
})
