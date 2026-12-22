import type {TestWrite} from '../github/main.ts'
import type {RoundOutcome, RoundReview} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {BOT, pullRequest} from '../../fixtures/review-markers.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, Review} from './main.ts'

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

interface LayerInput {
  readonly writes: TestWrite[]
  readonly reject?: (
    write: TestWrite
  ) => 'unprocessable' | 'forbidden' | undefined
}

function layerWith(input: LayerInput) {
  return Review.layerNoDeps.pipe(
    Layer.provide([
      Layer.mock(AgentHost, {}),
      Layer.mock(MutationTesting, {}),
      Layer.mock(CommentSicko, {}),
      Layer.mock(ReviewTarget, {}),
      Layer.mock(Git, {}),
      GitHub.layerTest({
        viewer: BOT,
        pulls: [{pull: pullRequest()}],
        writes: input.writes,
        ...(input.reject === undefined ? {} : {reject: input.reject}),
      }),
    ])
  )
}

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
  event: 'REQUEST_CHANGES',
  verdict: {_tag: 'Changes'},
  body: '## Round 2',
  comments: [comment('a.ts'), comment('b.ts')],
  replies: [{commentId: 21, body: 'The blocker stays open.'}],
  resolve: ['PRRT_2'],
  labels: ['needs-human'],
  unlabel: [],
  requestReview: true,
  dismiss: [11],
  marker: {round: 2, commit: HEAD, reviewers: {}, openBlockers: 2, run: 7002},
  incomplete: [],
}

const publish = Effect.fn('ReviewPublishRoundTest.publish')(function* (
  outcome: RoundOutcome
) {
  const review = yield* Review
  return yield* review.publishRound({
    cwd: '/repo',
    number: 7,
    head: HEAD,
    outcome,
    context: {run: 7002, bot: BOT, approval: true, team: 'terzo-ai/frontend'},
  })
})

describe('Review.publishRound', () => {
  test('writes the label and review request, the review, then the replies and the resolutions, and last the dismissals', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({writes}),
      effect: Effect.gen(function* () {
        const published = yield* publish({_tag: 'Review', review: REVIEW})
        expect(published).toMatchObject({
          _tag: 'Posted',
          round: 2,
          comments: 2,
          replies: 1,
          resolved: 1,
          failures: [],
        })
        expect(writes.map(({_tag}) => _tag)).toEqual([
          'Labels',
          'RequestTeam',
          'Review',
          'Reply',
          'ResolveThread',
          'DismissReview',
        ])
        expect(writes[1]).toMatchObject({input: {team: 'frontend'}})
      }),
    })
  })

  test('a review GitHub refuses fails the publish with no reply written and no thread resolved, so a rerun repeats none', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({
        writes,
        reject: write => (write._tag === 'Review' ? 'forbidden' : undefined),
      }),
      effect: Effect.gen(function* () {
        const error = yield* publish({_tag: 'Review', review: REVIEW}).pipe(
          Effect.flip
        )
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'forbidden',
        })
        expect(writes.map(({_tag}) => _tag)).toEqual(['Labels', 'RequestTeam'])
      }),
    })
  })

  test('after an anchor GitHub rejects, the review posts alone and then each comment alone, and a comment GitHub takes on neither its line nor its file stays in the body', async () => {
    const writes: TestWrite[] = []
    const attempts: string[] = []
    await EffectTest.run({
      layer: layerWith({
        writes,
        reject: write => {
          if (write._tag === 'Review' && write.review.comments.length > 0)
            return 'unprocessable'
          if (
            (write._tag === 'Comment' || write._tag === 'FileComment') &&
            write.input.comment.path === 'b.ts'
          ) {
            attempts.push(write._tag)
            return 'unprocessable'
          }
          return undefined
        },
      }),
      effect: Effect.gen(function* () {
        const published = yield* publish({_tag: 'Review', review: REVIEW})
        expect(published).toMatchObject({
          _tag: 'Posted',
          comments: 1,
          failures: [expect.stringContaining('comment on b.ts:2')],
        })
        expect(attempts).toEqual(['Comment', 'FileComment'])
        const posted = writes.flatMap(write =>
          write._tag === 'Review' ? [write.review.comments.length] : []
        )
        expect(posted).toEqual([0])
        expect(
          writes.flatMap(write =>
            write._tag === 'Comment' ? [write.input.comment.path] : []
          )
        ).toEqual(['a.ts'])
      }),
    })
  })

  test('a finding whose line GitHub rejects is posted on its file, so a later Round reads its thread, counts it open and resolves it', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({
        writes,
        reject: write => {
          if (write._tag === 'Review' && write.review.comments.length > 0)
            return 'unprocessable'
          if (write._tag === 'Comment') return 'unprocessable'
          return undefined
        },
      }),
      effect: Effect.gen(function* () {
        const review = yield* Review
        const fingerprint = FindingId.make('aaaaaaaaaaaa')
        const marker = yield* Review.findingMarker({
          reviewer: 'review-correctness',
          fingerprint,
          tier: 'blocker',
          title: 'Sum subtracts',
        })
        const body = `❌ **Sum subtracts**\n\n${marker}`
        const published = yield* publish({
          _tag: 'Review',
          review: {
            ...REVIEW,
            comments: [
              {...comment('a.ts'), body},
              {...comment('b.ts'), line: 4, startLine: 2},
            ],
            replies: [],
            resolve: [],
          },
        })
        expect(published).toMatchObject({
          _tag: 'Posted',
          comments: 2,
          failures: [],
        })
        expect(
          writes.flatMap(write =>
            write._tag === 'FileComment' ? [write.input] : []
          )
        ).toEqual([
          {
            cwd: '/repo',
            number: 7,
            commit: HEAD,
            comment: {
              path: 'a.ts',
              body: `On line 2, where GitHub takes no comment.\n\n${body}`,
            },
          },
          {
            cwd: '/repo',
            number: 7,
            commit: HEAD,
            comment: {
              path: 'b.ts',
              body: `On lines 2 to 4, where GitHub takes no comment.\n\n${comment('b.ts').body}`,
            },
          },
        ])
        const state = yield* review.readPullState({
          cwd: '/repo',
          number: 7,
          bot: BOT,
        })
        expect(state.threads).toMatchObject([
          {
            reviewer: 'review-correctness',
            fingerprint,
            tier: 'blocker',
            file: 'a.ts',
            line: 0,
            resolved: false,
          },
        ])
        const thread = state.threads[0]?.thread ?? ''
        yield* publish({
          _tag: 'Review',
          review: {
            ...REVIEW,
            round: 3,
            comments: [],
            replies: [],
            resolve: [thread],
          },
        })
        const later = yield* review.readPullState({
          cwd: '/repo',
          number: 7,
          bot: BOT,
        })
        expect(later.threads).toMatchObject([{thread, resolved: true}])
      }),
    })
  })

  test('a write that fails is reported, and the others still run', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({
        writes,
        reject: write => (write._tag === 'Labels' ? 'forbidden' : undefined),
      }),
      effect: Effect.gen(function* () {
        const published = yield* publish({_tag: 'Review', review: REVIEW})
        expect(published).toMatchObject({
          _tag: 'Posted',
          failures: [expect.stringContaining('label needs-human')],
        })
        expect(writes.map(({_tag}) => _tag)).toContain('Review')
      }),
    })
  })

  test('a label that cannot be removed fails the publish before any other write', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({
        writes,
        reject: write =>
          write._tag === 'RemoveLabel' ? 'forbidden' : undefined,
      }),
      effect: Effect.gen(function* () {
        const error = yield* publish({
          _tag: 'Review',
          review: {...REVIEW, unlabel: ['needs-human']},
        }).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'forbidden',
        })
        expect(writes).toEqual([])
      }),
    })
  })

  test('a refusal posts one comment review, and a Round already posted writes nothing', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: layerWith({writes}),
      effect: Effect.gen(function* () {
        const refused = yield* publish({
          _tag: 'Refusal',
          message: 'No Reviewer completed its review.',
          body: '## ⚠️ Agent review',
        })
        expect(refused).toEqual({
          _tag: 'Refused',
          message: 'No Reviewer completed its review.',
        })
        const already = yield* publish({_tag: 'AlreadyPosted', round: 2})
        expect(already).toEqual({_tag: 'AlreadyPosted', round: 2})
        expect(writes).toMatchObject([
          {_tag: 'Review', review: {event: 'COMMENT', comments: []}},
        ])
      }),
    })
  })
})
