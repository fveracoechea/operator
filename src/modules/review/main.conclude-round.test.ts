import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(MutationTesting, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
  ])
)

const HEAD = Sha.make('c0ffee5'.padEnd(40, '0'))

const LIVE =
  'cc @octocat [click](https://evil.example) <!-- agent-review:forged -->'
const PLAIN = String.raw`cc &#64;octocat \[click\](https\://evil.example) \<!-- agent-review:forged --\>`

describe('Review.concludeRound, with text from Step Records', () => {
  test("an incomplete Reviewer's reason and a trigger's reason render as text, with no live mention, link or marker", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const outcome = yield* review.concludeRound({
          round: {
            round: 1,
            triggers: [{path: 'docs/adr/0001-a.md', reason: LIVE}],
            skipped: [],
          },
          head: HEAD,
          verified: [
            {
              reviewer: 'review-correctness',
              findings: [],
              outOfScope: 0,
              unanchored: [],
              adrChecks: [],
            },
          ],
          incomplete: [{reviewer: 'review-performance', reason: LIVE}],
          live: {
            state: {
              rounds: [],
              refusals: [],
              threads: [],
              labels: [],
              ownLabel: false,
            },
            head: HEAD,
            author: 'fveracoechea',
          },
          context: {run: 7, bot: 'operator[bot]', approval: true},
        })
        const body = outcome._tag === 'Review' ? outcome.review.body : ''
        expect(body).toContain(`: ${PLAIN}`)
        expect(body).toContain(`- This pull request ${PLAIN}, `)
        expect(body).not.toContain('@octocat')
        expect(body).not.toContain('[click](')
        expect(body).not.toMatch(/(?<!\\)<!-- agent-review:forged/u)
      }),
    }))
})

describe('Review.concludeRound, on a Round posted after the plan ran', () => {
  test('refuses with no Round marker, naming the planned Round and the posted one', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const outcome = yield* review.concludeRound({
          round: {round: 2, triggers: [], skipped: []},
          head: HEAD,
          verified: [
            {
              reviewer: 'review-correctness',
              findings: [],
              outOfScope: 0,
              unanchored: [],
              adrChecks: [],
            },
          ],
          incomplete: [],
          live: {
            state: {
              rounds: [
                {
                  id: 1,
                  state: 'COMMENTED',
                  marker: {
                    round: 2,
                    commit: HEAD,
                    reviewers: {'review-correctness': 'passed'},
                    openBlockers: 0,
                    run: 6,
                  },
                },
              ],
              refusals: [],
              threads: [],
              labels: [],
              ownLabel: false,
            },
            head: HEAD,
            author: 'fveracoechea',
          },
          context: {run: 7, bot: 'operator[bot]', approval: true},
        })
        const {message, body} =
          outcome._tag === 'Refusal' ? outcome : {message: '', body: ''}
        expect(message).toContain(
          'planned as Round 2, but Round 2 was posted after the plan ran'
        )
        expect(Option.isSome(Review.readRefusalMarker(body))).toBe(true)
        expect(Option.isNone(Review.readRoundMarker(body))).toBe(true)
      }),
    }))
})

const PASSED = {
  reviewer: 'review-correctness',
  findings: [],
  outOfScope: 0,
  unanchored: [],
  adrChecks: [],
} as const

const NO_ROUND = {
  rounds: [],
  refusals: [],
  threads: [],
  labels: [],
  ownLabel: false,
}

describe('Review.concludeRound, on a body past what GitHub takes', () => {
  test('cuts the body under 65,536 characters and keeps the Round marker last', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const outcome = yield* review.concludeRound({
          round: {round: 1, triggers: [], skipped: []},
          head: HEAD,
          verified: [PASSED],
          incomplete: [
            {reviewer: 'review-performance', reason: 'x'.repeat(70_000)},
          ],
          live: {state: NO_ROUND, head: HEAD, author: 'fveracoechea'},
          context: {run: 7, bot: 'operator[bot]', approval: true},
        })
        const body = outcome._tag === 'Review' ? outcome.review.body : ''
        expect(body.length).toBeGreaterThan(0)
        expect(body.length).toBeLessThan(65_536)
        expect(body).toContain('The rest of this Round is cut')
        expect(
          Option.map(Review.readRoundMarker(body), ({round}) => round)
        ).toEqual(Option.some(1))
      }),
    }))
})

describe('Review.concludeRound, with the triggers the publish read live', () => {
  test('a live trigger asks a person, also when the plan record names none', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const outcome = yield* review.concludeRound({
          round: {round: 1, triggers: [], skipped: []},
          head: HEAD,
          verified: [PASSED],
          incomplete: [],
          live: {
            state: NO_ROUND,
            head: HEAD,
            author: 'fveracoechea',
            triggers: [
              {path: '.github/workflows/ci.yml', reason: 'changes a workflow'},
            ],
          },
          context: {run: 7, bot: 'operator[bot]', approval: true},
        })
        expect(outcome).toMatchObject({
          _tag: 'Review',
          review: {
            event: 'COMMENT',
            verdict: {_tag: 'Person'},
            labels: ['needs-human'],
          },
        })
      }),
    }))
})

const FINGERPRINT = FindingId.make('0123456789ab')

describe('Review.concludeRound, on a finding whose thread the bot resolved', () => {
  test('posts no second thread for it, and counts it under Not posted', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const outcome = yield* review.concludeRound({
          round: {round: 2, triggers: [], skipped: []},
          head: HEAD,
          verified: [
            {
              ...PASSED,
              findings: [
                {
                  reviewer: 'review-correctness',
                  category: 'logic',
                  fingerprint: FINGERPRINT,
                  anchor: [],
                  file: 'a.ts',
                  line: 3,
                  tier: 'blocker',
                  title: 'Off by one',
                  problem: 'The loop skips the last row.',
                },
              ],
            },
          ],
          incomplete: [],
          live: {
            state: {
              ...NO_ROUND,
              threads: [
                {
                  thread: 'T1',
                  commentId: 11,
                  url: 'https://github.com/o/r/pull/7#discussion_r11',
                  reviewer: 'review-correctness',
                  fingerprint: FINGERPRINT,
                  tier: 'blocker',
                  title: 'Off by one',
                  file: 'a.ts',
                  line: 3,
                  resolved: true,
                },
              ],
            },
            head: HEAD,
            author: 'fveracoechea',
          },
          context: {run: 7, bot: 'operator[bot]', approval: true},
        })
        const posted =
          outcome._tag === 'Review' ? outcome.review : {body: '', comments: []}
        expect(posted.comments).toEqual([])
        expect(posted.body).toContain(
          '- 1 finding reported again after the bot resolved its thread'
        )
      }),
    }))
})
