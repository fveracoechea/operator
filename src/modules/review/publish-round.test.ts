import type {TestWrite} from '../github/main.ts'
import type {RoundReview} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {BOT, pullRequest} from '../../fixtures/review-markers.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {FindingId} from './main.ts'
import {publishRound} from './publish-round.ts'

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

function comment(path: string) {
  return {
    path,
    line: 2,
    title: 'Sum subtracts',
    body: `❌ **Sum subtracts** in ${path}`,
    fingerprint: FindingId.make('aaaaaaaaaaaa'),
    reviewer: 'review-correctness',
    tier: 'blocker',
  } as const
}

const REVIEW: RoundReview = {
  round: 2,
  event: 'COMMENT',
  verdict: {_tag: 'Comment', hold: 'failed'},
  body: '## Round 2',
  comments: [comment('a.ts'), comment('b.ts'), comment('c.ts')],
  replies: [],
  resolve: [],
  labels: [],
  unlabel: [],
  requestReview: false,
  dismiss: [11],
  marker: {round: 2, commit: HEAD, reviewers: {}, openBlockers: 3, run: 7002},
  incomplete: [],
}

describe('publishRound, after an anchor GitHub rejects', () => {
  test('a comment that fails for another reason is reported, and the later comments and the dismissals still run', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: GitHub.layerTest({
        viewer: BOT,
        pulls: [{pull: pullRequest()}],
        writes,
        reject: write => {
          if (write._tag === 'Review' && write.review.comments.length > 0)
            return 'unprocessable'
          if (write._tag === 'Comment' && write.input.comment.path === 'b.ts')
            return 'forbidden'
          return undefined
        },
      }),
      effect: Effect.gen(function* () {
        const published = yield* publishRound({
          cwd: '/repo',
          number: 7,
          head: HEAD,
          outcome: {_tag: 'Review', review: REVIEW},
          context: {run: 7002, bot: BOT, approval: true},
        })
        expect(published).toMatchObject({
          _tag: 'Posted',
          comments: 2,
          failures: [expect.stringContaining('comment on b.ts:2')],
        })
        expect(
          writes.flatMap(write =>
            write._tag === 'Comment' ? [write.input.comment.path] : []
          )
        ).toEqual(['a.ts', 'c.ts'])
        expect(writes.some(write => write._tag === 'FileComment')).toBe(false)
        expect(writes.at(-1)?._tag).toBe('DismissReview')
      }),
    })
  })
})
