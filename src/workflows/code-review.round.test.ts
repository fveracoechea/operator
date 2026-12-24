import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {Conversation, TestWrite} from '../modules/github/main.ts'
import type {RoundContext} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  ALL_PASSED,
  BLOCKER,
  botRound,
  botThread,
  conversationOf,
  headOf,
  LISTED,
  NICE,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {
  AUTHOR,
  reviewedConversation,
  threadComment,
} from '../fixtures/review-markers.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Review} from '../modules/review/main.ts'
import {CodeReview} from './code-review.ts'

interface RunRoundInput {
  readonly cwd: string
  readonly round: RoundContext
  readonly steps?: readonly string[]
}

/** Runs the code-review Workflow as a Round on pull request 7 of `cwd`. */
function runRound(input: RunRoundInput) {
  const {cwd, round, steps} = input
  return runSelected({
    definition: CodeReview,
    input: {target: {_tag: 'PullRequest', number: 7}, round},
    cwd,
    ...(steps === undefined ? {} : {steps}),
  })
}

describe('a Round on a pull request', () => {
  test('a first Round posts one review as the bot, with a Round marker naming its run and a finding marker on each comment', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        scripts: {
          'correctness-reviewer': {findings: [BLOCKER]},
          'performance-reviewer': {findings: [NICE]},
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const head = yield* headOf(cwd)
        const run = yield* runRound({cwd, round: roundOf(7001)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {
            _tag: 'Posted',
            round: 1,
            event: 'REQUEST_CHANGES',
            comments: 2,
            failures: [],
          },
        })
        const [review] = reviewsIn(writes)
        expect(review?.commit).toBe(head)
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
        ).toEqual({
          round: 1,
          commit: head,
          reviewers: {
            'review-correctness': 'findings',
            'review-frontend-quality': 'passed',
            'review-architecture': 'passed',
            'review-performance': 'findings',
            'review-accessibility': 'passed',
          },
          openBlockers: 1,
          run: 7001,
        })
        expect(
          review?.comments.map(({path, body}) => [
            path,
            Option.getOrThrow(Review.readFindingMarker(body)).reviewer,
          ])
        ).toEqual([
          ['a.ts', 'review-correctness'],
          ['b.tsx', 'review-performance'],
        ])
        expect(
          calls.every(({prompt}) => !prompt.includes('Judge these threads'))
        ).toBe(true)
      }),
    })
  })

  test("the step-0 fixture with its last Round as Round 3 gets Round 4: the Reviewer that raised the open thread judges it with the author's answer, and the bot replies and resolves it", async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const conversation = reviewedConversation()
    const answered: Conversation = {
      ...conversation,
      reviews: conversation.reviews.map(review => ({
        ...review,
        body: review.body.replace('{"round":2,', '{"round":3,'),
      })),
      threads: conversation.threads.map((thread, index) =>
        index === 2
          ? {
              ...thread,
              comments: [
                ...thread.comments,
                {
                  id: 999,
                  author: AUTHOR,
                  body: 'The parent memoizes the row now.\n\n<!-- agent-review:answer answered -->',
                  url: '#r999',
                },
              ],
            }
          : thread
      ),
    }
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        conversation: answered,
        scripts: {
          'performance-reviewer': {
            findings: [],
            verdicts: [
              {
                fingerprint: 'd0e99bfcab45',
                accepted: true,
                reply: 'The memo holds the row.',
              },
            ],
          },
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const run = yield* runRound({cwd, round: roundOf(7005)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', round: 4, resolved: 1, replies: 1},
        })
        const performance = calls.find(
          ({agent}) => agent === 'performance-reviewer'
        )
        expect(performance?.prompt).toContain('`d0e99bfcab45`')
        expect(performance?.prompt).toContain(
          'The parent memoizes the row now.'
        )
        expect(
          calls
            .filter(({agent}) => agent !== 'performance-reviewer')
            .some(({prompt}) => prompt.includes('d0e99bfcab45'))
        ).toBe(false)
        expect(writes).toContainEqual({
          _tag: 'Reply',
          input: {
            cwd,
            number: 7,
            commentId: threadComment(2),
            body: 'The answer holds. The memo holds the row.\n\n<!-- agent-review:reply -->',
          },
        })
        expect(writes).toContainEqual({
          _tag: 'ResolveThread',
          input: {cwd, thread: 'PRRT_3'},
        })
        const [review] = reviewsIn(writes)
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
        ).toMatchObject({round: 4, run: 7005, openBlockers: 0})
      }),
    })
  })
})

describe('the scope of a Round', () => {
  test('a blocker off the added lines moves to the nearest one, and a nice to have off them is counted, not posted', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        scripts: {
          'correctness-reviewer': {findings: [{...BLOCKER, line: 1}]},
          'performance-reviewer': {
            findings: [{...NICE, file: 'a.ts', line: 1}],
          },
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* runRound({cwd, round: roundOf(7001)})
        const [review] = reviewsIn(writes)
        expect(review?.comments.map(({path, line}) => [path, line])).toEqual([
          ['a.ts', 2],
        ])
        expect(review?.body).toContain('1 nice to have off the reviewed lines')
      }),
    })
  })

  test('a carried blocker with no verdict stays open and requests changes, and a Reviewer with nothing new to read is skipped', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({calls, writes, seed, author: LISTED}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const head = yield* headOf(cwd)
        const earlier = yield* botRound({
          id: 1,
          state: 'CHANGES_REQUESTED',
          marker: {
            round: 1,
            commit: head,
            reviewers: {...ALL_PASSED, 'review-correctness': 'findings'},
            openBlockers: 1,
            run: 7001,
          },
        })
        const thread = yield* botThread({
          id: 501,
          reviewer: 'review-correctness',
          fingerprint: 'aaaaaaaaaaaa',
          tier: 'blocker',
          title: 'Sum subtracts',
          path: 'a.ts',
          line: 2,
        })
        seed.current = conversationOf({reviews: [earlier], threads: [thread]})
        const run = yield* runRound({cwd, round: roundOf(7002)})
        expect(run.result).toMatchObject({
          _tag: 'Round',
          published: {_tag: 'Posted', round: 2, event: 'REQUEST_CHANGES'},
        })
        expect(calls.map(({agent}) => agent)).toEqual(['correctness-reviewer'])
        const [review] = reviewsIn(writes)
        expect(review?.body).toContain('gave no verdict on 1 open blocker')
        expect(
          Option.getOrThrow(Review.readRoundMarker(review?.body ?? ''))
            .reviewers
        ).toEqual({'review-correctness': 'findings'})
      }),
    })
  })
})
