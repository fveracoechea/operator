import type {PostReviewInput} from '../github/main.ts'
import type {ApprovedReview} from './schemas.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Sha} from '../git/main.ts'
import {GitHub, GitHubError} from '../github/main.ts'
import {publishReview} from './publish.ts'
import {FindingId} from './schemas.ts'

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

const REJECTED = new GitHubError({
  reason: 'unprocessable',
  request: 'api POST repos/{owner}/{repo}/pulls/7/reviews',
  detail: 'pull_request_review_thread.line must be part of the diff',
})

/** A GitHub that takes a review only when `accepts` says so. */
function layerWith(
  posted: PostReviewInput[],
  accepts: (input: PostReviewInput) => boolean,
  viewer: Effect.Effect<string> = Effect.succeed('bo')
) {
  return Layer.mock(GitHub, {
    pullRequest: () =>
      Effect.succeed({
        number: 7,
        title: 'Feature',
        url: 'https://github.com/o/r/pull/7',
        author: 'ana',
        headSha: HEAD,
        baseBranch: 'main',
      }),
    viewer: () => viewer,
    postReview: input => {
      if (!accepts(input)) return Effect.fail(REJECTED)
      posted.push(input)
      return Effect.succeed({
        id: 1,
        url: 'https://github.com/o/r/pull/7#r1',
      })
    },
  })
}

const APPROVED: ApprovedReview = {
  event: 'REQUEST_CHANGES',
  body: '## ❌ Request changes',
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
    {
      path: 'src/sum.ts',
      line: 2,
      title: 'Sum subtracts',
      body: '🚫 **Sum subtracts**',
      fingerprint: FindingId.make('bbbbbbbbbbbb'),
      reviewer: 'review-correctness',
      tier: 'blocker',
    },
  ],
}

describe('Review.publish on a rejected inline comment', () => {
  test('posts the review with every comment in its body, so the review is not lost', async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith(posted, ({review}) => review.comments.length === 0),
      effect: Effect.gen(function* () {
        const published = yield* publishReview({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: APPROVED,
        })
        expect(posted.map(({review: sent}) => sent)).toEqual([
          {
            commit: HEAD,
            event: 'REQUEST_CHANGES',
            body: [
              '## ❌ Request changes',
              '',
              '> GitHub took no inline comment, since one names a line it does not accept, so each comment is below.',
              '',
              '### `src/list.ts:7-9`',
              '',
              '💡 **Scan in a loop**',
              '',
              '### `src/sum.ts:2`',
              '',
              '🚫 **Sum subtracts**',
            ].join('\n'),
            comments: [],
          },
        ])
        expect(published).toMatchObject({
          event: 'REQUEST_CHANGES',
          comments: 0,
        })
      }),
    })
  })

  test('fails with what GitHub said when it rejects the review itself', async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith(posted, () => false),
      effect: Effect.gen(function* () {
        const error = yield* publishReview({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: APPROVED,
        }).pipe(Effect.flip)
        expect(error).toEqual(REJECTED)
        expect(posted).toEqual([])
      }),
    })
  })
})

describe('Review.publish of a comment', () => {
  test('never asks GitHub for the viewer, whose token may not allow it', async () => {
    const posted: PostReviewInput[] = []
    return EffectTest.run({
      layer: layerWith(
        posted,
        () => true,
        Effect.die(new Error('GET user asked'))
      ),
      effect: Effect.gen(function* () {
        const published = yield* publishReview({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          approved: {...APPROVED, event: 'COMMENT'},
        })
        expect(published.event).toBe('COMMENT')
        expect(posted).toHaveLength(1)
      }),
    })
  })
})
