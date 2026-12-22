import type {Conversation} from '../github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {
  AUTHOR,
  BOT,
  REVIEWED,
  pullRequest,
  refusedConversation,
  reviewedConversation,
  threadComment,
} from '../../fixtures/review-markers.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, Review} from './main.ts'

function layerWith(conversation: Conversation) {
  return Review.layerNoDeps.pipe(
    Layer.provide([
      Layer.mock(AgentHost, {}),
      Layer.mock(MutationTesting, {}),
      Layer.mock(CommentSicko, {}),
      Layer.mock(ReviewTarget, {}),
      Layer.mock(Git, {}),
      GitHub.layerTest({pulls: [{pull: pullRequest(), conversation}]}),
    ])
  )
}

const read = Effect.gen(function* () {
  const review = yield* Review
  return yield* review.readPullState({cwd: '/repo', number: 7, bot: BOT})
})

function withThread(
  conversation: Conversation,
  index: number,
  change: (
    thread: Conversation['threads'][number]
  ) => Conversation['threads'][number]
): Conversation {
  return {
    ...conversation,
    threads: conversation.threads.map((thread, at) =>
      at === index ? change(thread) : thread
    ),
  }
}

describe('Review.readPullState', () => {
  test("reads the step-0 fixture's Rounds, threads and answers from the bot's markers", async () =>
    EffectTest.run({
      layer: layerWith(reviewedConversation()),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(
          state.rounds.map(({id, state: posted, marker}) => [
            id,
            posted,
            marker.round,
            marker.run,
          ])
        ).toEqual([
          [1, 'CHANGES_REQUESTED', 1, 7001],
          [2, 'COMMENTED', 2, 7003],
        ])
        expect(state.threads).toEqual([
          {
            thread: 'PRRT_1',
            commentId: threadComment(0),
            url: `https://github.com/terzo-ai/cerebro/pull/42#discussion_r${threadComment(0)}`,
            reviewer: 'review-architecture',
            fingerprint: FindingId.make('c1f08dd36661'),
            tier: 'blocker',
            title: 'Caller assembles the view',
            file: 'src/view.tsx',
            line: 2,
            resolved: true,
            escalation: 'principle',
          },
          {
            thread: 'PRRT_2',
            commentId: threadComment(1),
            url: `https://github.com/terzo-ai/cerebro/pull/42#discussion_r${threadComment(1)}`,
            reviewer: 'review-correctness',
            fingerprint: FindingId.make('1d3629ab03df'),
            tier: 'blocker',
            title: 'The view reads a value the change removed',
            file: 'src/view.tsx',
            line: 2,
            resolved: true,
            answer: {
              kind: 'fixed',
              commit: REVIEWED,
              text: 'Line 1 now reads the new value.',
            },
            moved: true,
          },
          {
            thread: 'PRRT_3',
            commentId: threadComment(2),
            url: `https://github.com/terzo-ai/cerebro/pull/42#discussion_r${threadComment(2)}`,
            reviewer: 'review-performance',
            fingerprint: FindingId.make('d0e99bfcab45'),
            tier: 'nice-to-have',
            title: 'The new line renders on every pass',
            file: 'src/view.tsx',
            line: 4,
            resolved: false,
          },
        ])
        expect(state).toMatchObject({refusals: [], labels: [], ownLabel: false})
      }),
    }))

  test("reads the fixture's refusal, which is no Round", async () =>
    EffectTest.run({
      layer: layerWith(refusedConversation()),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(state.rounds).toEqual([])
        expect(state.refusals).toEqual([
          {
            commit: Sha.make('ed17f10a2b3c4d5e6f708192a3b4c5d6e7f80912'),
            digest: 'f6211b15457479b3',
          },
        ])
      }),
    }))

  test('ignores a marker that another login wrote', async () => {
    const forged = reviewedConversation()
    await EffectTest.run({
      layer: layerWith({
        ...forged,
        reviews: forged.reviews.map(review => ({...review, author: AUTHOR})),
        threads: forged.threads.map(thread => ({
          ...thread,
          comments: thread.comments.map(comment => ({
            ...comment,
            author: AUTHOR,
          })),
        })),
      }),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(state.rounds).toEqual([])
        expect(state.threads).toEqual([])
      }),
    })
  })

  test("ignores a marker written by a user whose login is the bot's without [bot]", async () => {
    const slug = BOT.replace('[bot]', '')
    const forged = reviewedConversation()
    await EffectTest.run({
      layer: layerWith({
        ...forged,
        reviews: forged.reviews.map(review => ({...review, author: slug})),
        threads: forged.threads.map(thread => ({
          ...thread,
          comments: thread.comments.map(comment => ({
            ...comment,
            author: slug,
          })),
        })),
        labels: ['needs-human'],
        labelEvents: [{label: 'needs-human', actor: slug}],
      }),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(slug).not.toBe(BOT)
        expect(state.rounds).toEqual([])
        expect(state.threads).toEqual([])
        expect(state.ownLabel).toBe(false)
      }),
    })
  })

  test('a thread someone else resolved stays open, and one the bot resolved by its GraphQL login is resolved', async () =>
    EffectTest.run({
      layer: layerWith(
        withThread(
          withThread(reviewedConversation(), 0, thread => ({
            ...thread,
            resolvedBy: AUTHOR,
          })),
          1,
          thread => ({...thread, resolvedBy: 'terzo-frontend-automation'})
        )
      ),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(state.threads.map(({resolved}) => resolved)).toEqual([
          false,
          true,
          false,
        ])
      }),
    }))

  test("an author's reply after the bot's last word reaches the Reviewer, in prose too", async () =>
    EffectTest.run({
      layer: layerWith(
        withThread(reviewedConversation(), 2, thread => ({
          ...thread,
          comments: [
            ...thread.comments,
            {
              id: 999,
              author: AUTHOR,
              body: 'The parent no longer re-renders.',
              url: '#r999',
            },
          ],
        }))
      ),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(state.threads[2]?.answer).toEqual({
          kind: 'answered',
          text: 'The parent no longer re-renders.',
        })
      }),
    }))

  test.each([
    ['the bot added needs-human last', [BOT], true],
    ['a person added needs-human', [AUTHOR], false],
    ['the bot added it and a person added it again', [BOT, AUTHOR], false],
  ])('%s', async (_, actors, own) =>
    EffectTest.run({
      layer: layerWith({
        ...reviewedConversation(),
        labels: ['needs-human'],
        labelEvents: actors.map(actor => ({label: 'needs-human', actor})),
      }),
      effect: Effect.gen(function* () {
        const state = yield* read
        expect(state.ownLabel).toBe(own)
      }),
    })
  )
})
