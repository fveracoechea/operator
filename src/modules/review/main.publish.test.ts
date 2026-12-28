import type {PostReviewInput} from '../github/main.ts'
import type {ApprovedReview} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, HeadMoved, Review} from './main.ts'

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

interface LayerInput {
  readonly viewer: string
  readonly posted: PostReviewInput[]
  readonly author?: string
}

function layerWith(input: LayerInput) {
  const {viewer, posted, author = 'ana'} = input
  return Review.layerNoDeps.pipe(
    Layer.provide([
      Layer.mock(AgentHost, {}),
      Layer.mock(CommentSicko, {}),
      Layer.mock(ReviewTarget, {}),
      Layer.mock(Git, {}),
      Layer.mock(MutationTesting, {}),
      GitHub.layerTest({
        pulls: [
          {
            pull: {
              number: 7,
              title: 'Feature',
              url: 'https://github.com/o/r/pull/7',
              author,
              headSha: HEAD,
              baseBranch: 'main',
            },
          },
        ],
        viewer,
        posted,
      }),
    ])
  )
}

const APPROVED: ApprovedReview = {
  event: 'APPROVE',
  body: '## ✅ Approve\n\n0 blockers and 1 nice to have from 5 of 5 Reviewers.',
  comments: [
    {
      path: 'src/list.ts',
      line: 9,
      startLine: 7,
      title: 'Scan in a loop',
      body: '💡 **Scan in a loop**',
      fingerprint: FindingId.make('aaaaaaaaaaaa'),
      reviewer: 'review-performance',
      tier: 'nice-to-have',
    },
  ],
}

describe('Review.publish', () => {
  test('posts one review on the reviewed commit with its inline comments, as the developer', async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith({viewer: 'bo', posted}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const published = yield* review.publish({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: APPROVED,
        })
        expect(posted).toEqual([
          {
            cwd: '/repo',
            number: 7,
            review: {
              commit: HEAD,
              event: 'APPROVE',
              body: APPROVED.body,
              comments: [
                {
                  path: 'src/list.ts',
                  line: 9,
                  startLine: 7,
                  body: '💡 **Scan in a loop**',
                },
              ],
            },
          },
        ])
        expect(published).toEqual({
          url: 'https://github.com/o/r/pull/7#pullrequestreview-1',
          event: 'APPROVE',
          intended: 'APPROVE',
          comments: 1,
          ownPullRequest: false,
        })
      }),
    })
  })

  test('posts nothing and fails when the pull request head is no longer the reviewed commit', async () => {
    const posted: PostReviewInput[] = []
    const reviewed = Sha.make('a'.repeat(40))
    return EffectTest.run({
      layer: layerWith({viewer: 'bo', posted}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const error = yield* review
          .publish({
            cwd: '/repo',
            number: 7,
            commit: reviewed,
            approved: APPROVED,
          })
          .pipe(Effect.flip)
        expect(error).toEqual(new HeadMoved({number: 7, reviewed, head: HEAD}))
        expect(error.message).toBe(
          'Pull request #7 is now at c0ffee5, and the draft reviewed aaaaaaa, so nothing was posted. Run the review again: operator workflow code-review --pr 7 --records fresh'
        )
        expect(posted).toEqual([])
      }),
    })
  })

  test.each(['APPROVE', 'REQUEST_CHANGES'] as const)(
    "posts %s as a comment on the developer's own pull request, and says why",
    async event => {
      const posted: PostReviewInput[] = []
      return EffectTest.run({
        layer: layerWith({viewer: 'ana', posted}),
        effect: Effect.gen(function* () {
          const review = yield* Review
          const published = yield* review.publish({
            cwd: '/repo',
            number: 7,
            commit: HEAD,
            approved: {...APPROVED, event},
          })
          const body = posted[0]?.review.body ?? ''
          expect(posted[0]?.review.event).toBe('COMMENT')
          expect(body.split('\n')[0]).toBe('## ✅ Approve')
          expect(body).toContain('does not let the author of a pull request')
          expect(published).toMatchObject({
            event: 'COMMENT',
            intended: event,
            ownPullRequest: true,
          })
        }),
      })
    }
  )

  test("posts a comment on the developer's own pull request as it is", async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith({viewer: 'ana', posted}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const published = yield* review.publish({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: {...APPROVED, event: 'COMMENT'},
        })
        expect(posted[0]?.review.body).toBe(APPROVED.body)
        expect(published.ownPullRequest).toBe(false)
      }),
    })
  })

  test('never takes a deleted author for the developer', async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith({viewer: 'ghost', posted, author: 'ghost'}),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const published = yield* review.publish({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: APPROVED,
        })
        expect(posted[0]?.review.event).toBe('APPROVE')
        expect(published.ownPullRequest).toBe(false)
      }),
    })
  })
})
