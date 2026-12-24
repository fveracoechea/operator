import type {Scripts, Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  ALL_PASSED,
  botRound,
  botThread,
  conversationOf,
  headOf,
  LISTED,
  NO_REPORT,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Sha} from '../modules/git/main.ts'
import {Review} from '../modules/review/main.ts'
import {CodeReview} from './code-review.ts'

const OPTED_IN = '{"reviewers": ["comment-sicko"]}'

/**
 * A clone where pull request 7 adds two commented lines to `a.ts`, opted into
 * Comment Sicko at the base.
 */
const commented = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '${OPTED_IN}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const a = 1\\n// adds one\\nexport const total = a + 1 // the total\\n' > a.ts",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

/**
 * A clone where pull request 7's first commit, tagged `first`, adds comments
 * and a suppression to `a.ts`, and its second deletes one comment and the
 * suppression.
 */
const cleaned = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '${OPTED_IN}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const a = 1\\n// adds one\\nexport const total = a + 1 // oxlint-disable-line no-magic-numbers\\n// still here\\nexport const b = 2\\n' > a.ts",
  'git add -A',
  'git commit -q -m first',
  'git tag first',
  "printf 'export const a = 1\\nexport const total = a + 1\\n// still here\\nexport const b = 2\\nexport const c = 3\\n' > a.ts",
  'git add -A',
  'git commit -q -m second',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

/**
 * A clone whose base already holds `// adds one`, where pull request 7's first
 * commit, tagged `first`, adds the same comment on a new line and its second
 * deletes that one.
 */
const repeated = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '${OPTED_IN}' > .github/agent-review.json`,
  "printf '// adds one\\nexport const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf '// adds one\\nexport const a = 1\\nexport const b = 2\\n// adds one\\nexport const c = 3\\n' > a.ts",
  'git add -A',
  'git commit -q -m first',
  'git tag first',
  "printf '// adds one\\nexport const a = 1\\nexport const b = 2\\nexport const c = 3\\n' > a.ts",
  'git add -A',
  'git commit -q -m second',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

const DELETIONS = {
  deletions: [
    {path: 'a.ts', text: '// adds one'},
    {path: 'a.ts', text: '// the total'},
  ],
  keeps: [],
  flags: [],
}

const NOTHING = {deletions: [], keeps: [], flags: []}

interface RoundInput {
  readonly scripts: Scripts
  readonly writes: TestWrite[]
}

/** Runs Round 1 on `commented` for a listed author. */
async function firstRound(input: RoundInput) {
  const {scripts, writes} = input
  const calls: RunInput<ReportSchema>[] = []
  const seed: Seed = {}
  return EffectTest.runLive({
    layer: roundLayer({calls, writes, scripts, seed, author: LISTED}),
    effect: Effect.gen(function* () {
      const cwd = yield* commented
      seed.head = yield* headOf(cwd)
      yield* runSelected({
        definition: CodeReview,
        input: {target: {_tag: 'PullRequest', number: 7}, round: roundOf(7001)},
        cwd,
      })
      const [review] = reviewsIn(writes)
      if (review === undefined)
        return yield* Effect.die(new Error('no review posted'))
      return review
    }),
  })
}

interface CommentThreadInput {
  readonly id: number
  readonly title: string
  readonly line: number
  readonly comment: string
}

/** An open thread Comment Sicko opened on `a.ts` in an earlier Round. */
function commentThread(input: CommentThreadInput) {
  const {id, title, line, comment} = input
  return botThread({
    id,
    reviewer: 'comment-sicko',
    fingerprint: `${id}`.repeat(6),
    tier: 'nice-to-have',
    title,
    path: 'a.ts',
    line,
    comment,
  })
}

describe('a Round with Comment Sicko on', () => {
  test('posts its deletions as suggestions beside a finding on the same line, and approves', async () => {
    const writes: TestWrite[] = []
    const review = await firstRound({
      writes,
      scripts: {
        'comment-sicko': DELETIONS,
        'correctness-reviewer': {
          findings: [
            {
              file: 'a.ts',
              line: 3,
              tier: 'nice-to-have',
              category: 'edge-case',
              title: 'Total skips zero',
              problem: 'It never checks zero.',
            },
          ],
        },
      },
    })
    expect(review.event).toBe('APPROVE')
    const markers = review.comments.map(({body}) =>
      Option.getOrThrow(Review.readFindingMarker(body))
    )
    expect(
      markers.map(({reviewer, title, comment}) => ({reviewer, title, comment}))
    ).toEqual([
      {
        reviewer: 'review-correctness',
        title: 'Total skips zero',
        comment: undefined,
      },
      {
        reviewer: 'comment-sicko',
        title: 'Delete this comment',
        comment: '// adds one',
      },
      {
        reviewer: 'comment-sicko',
        title: 'Delete this comment',
        comment: '// the total',
      },
    ])
    expect(review.comments[2]?.body).toContain(
      '```suggestion\nexport const total = a + 1\n```'
    )
    expect(review.body).toContain(
      'Comment Sicko suggests deleting 2 comments and flags 0 symbols to reshape'
    )
    const marker = Option.getOrThrow(Review.readRoundMarker(review.body))
    expect(marker.reviewers).toEqual({
      ...ALL_PASSED,
      'review-correctness': 'findings',
      'comment-sicko': 'findings',
    })
  })

  test('approves when Comment Sicko gives no report', async () => {
    const writes: TestWrite[] = []
    const review = await firstRound({
      writes,
      scripts: {'comment-sicko': NO_REPORT},
    })
    expect(review.event).toBe('APPROVE')
    expect(review.body).toContain('- Comment Sicko: timeout')
  })

  test('resolves each thread whose comment or suppression is gone at head, with no model and no reply', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        seed,
        author: LISTED,
        scripts: {'comment-sicko': NOTHING},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* cleaned
        seed.head = yield* headOf(cwd)
        const tagged = yield* GitTest.shell({
          cwd,
          script: 'git rev-parse first',
        })
        const first = Sha.make(tagged)
        const earlier = yield* botRound({
          id: 1,
          state: 'APPROVED',
          marker: {
            round: 1,
            commit: first,
            reviewers: {...ALL_PASSED, 'comment-sicko': 'findings'},
            openBlockers: 0,
            run: 7001,
          },
        })
        const threads = yield* Effect.all(
          [
            commentThread({
              id: 11,
              title: 'Delete this comment',
              line: 2,
              comment: '// adds one',
            }),
            commentThread({
              id: 12,
              title: 'Delete this comment',
              line: 4,
              comment: '// still here',
            }),
            commentThread({
              id: 13,
              title: 'Reshape total with a type',
              line: 3,
              comment: '// oxlint-disable-line no-magic-numbers',
            }),
            commentThread({
              id: 14,
              title: 'Reshape b with a rename',
              line: 5,
              comment: '// still here',
            }),
          ],
          {concurrency: 'unbounded'}
        )
        seed.current = conversationOf({reviews: [earlier], threads})
        yield* runSelected({
          definition: CodeReview,
          input: {
            target: {_tag: 'PullRequest', number: 7},
            round: roundOf(7002),
          },
          cwd,
        })
        expect(
          writes.flatMap(write =>
            write._tag === 'ResolveThread' ? [write.input.thread] : []
          )
        ).toEqual(['PRRT_11', 'PRRT_13'])
        expect(writes.filter(({_tag}) => _tag === 'Reply')).toEqual([])
        const sicko = calls.find(({agent}) => agent === 'comment-sicko')
        expect(sicko?.prompt).not.toMatch(/thread/iu)
        const [review] = reviewsIn(writes)
        const marker = Option.getOrThrow(
          Review.readRoundMarker(review?.body ?? '')
        )
        expect(marker.reviewers['comment-sicko']).toBe('findings')
      }),
    })
  })

  test('resolves a thread whose comment the pull request deleted, though the base file holds the same text elsewhere', async () => {
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({
        calls: [],
        writes,
        seed,
        author: LISTED,
        scripts: {'comment-sicko': NOTHING},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* repeated
        seed.head = yield* headOf(cwd)
        const tagged = yield* GitTest.shell({
          cwd,
          script: 'git rev-parse first',
        })
        const earlier = yield* botRound({
          id: 1,
          state: 'APPROVED',
          marker: {
            round: 1,
            commit: Sha.make(tagged),
            reviewers: {...ALL_PASSED, 'comment-sicko': 'findings'},
            openBlockers: 0,
            run: 7001,
          },
        })
        const thread = yield* commentThread({
          id: 11,
          title: 'Delete this comment',
          line: 4,
          comment: '// adds one',
        })
        seed.current = conversationOf({reviews: [earlier], threads: [thread]})
        yield* runSelected({
          definition: CodeReview,
          input: {
            target: {_tag: 'PullRequest', number: 7},
            round: roundOf(7002),
          },
          cwd,
        })
        expect(
          writes.flatMap(write =>
            write._tag === 'ResolveThread' ? [write.input.thread] : []
          )
        ).toEqual(['PRRT_11'])
      }),
    })
  })
})
