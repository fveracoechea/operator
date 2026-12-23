import type {ConcludeInput, Verified, VerifiedFinding} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
    Layer.mock(MutationTesting, {}),
  ])
)

const NICE: VerifiedFinding = {
  reviewer: 'review-performance',
  fingerprint: FindingId.make('aaaaaaaaaaaa'),
  file: 'src/list.ts',
  line: 7,
  tier: 'nice-to-have',
  category: 'collection-work',
  title: 'Scan in a loop',
  problem: 'It scans the list per item.',
  anchor: ['for (const a of all) all.find(b => b.id === a.id)'],
}

const BLOCKER: VerifiedFinding = {
  reviewer: 'review-correctness',
  fingerprint: FindingId.make('bbbbbbbbbbbb'),
  file: 'src/a.ts',
  line: 3,
  endLine: 4,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts, ask @org/team',
  problem: 'It returns a - b.',
  fix: {kind: 'example', language: 'ts', code: 'a + b'},
  rule: {kind: 'opinion', label: 'Name the unit', path: 'skills/x.md'},
  anchor: ['export const sum = (a, b) => a - b'],
}

function verified(
  reviewer: Verified['reviewer'],
  findings: readonly VerifiedFinding[]
): Verified {
  return {reviewer, findings, outOfScope: 0, unanchored: [], adrChecks: []}
}

const conclude = Effect.fn('ReviewConcludeTest.conclude')(function* (
  input: ConcludeInput
) {
  const review = yield* Review
  return yield* review.conclude(input)
})

describe('Review.conclude', () => {
  test('requests changes when any finding is a blocker', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [
            verified('review-correctness', [BLOCKER]),
            verified('review-performance', [NICE]),
          ],
          incomplete: [],
        })
        expect(draft.event).toBe('REQUEST_CHANGES')
        expect(draft.body).toContain('1 blocker and 1 nice to have')
      }),
    }))

  test('approves with no blocker when every Reviewer completed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [verified('review-performance', [NICE])],
          incomplete: [],
        })
        expect(draft.event).toBe('APPROVE')
      }),
    }))

  test('only comments when a Reviewer did not complete, and names it', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [verified('review-performance', [])],
          incomplete: [{reviewer: 'review-accessibility', reason: 'timeout'}],
        })
        expect(draft.event).toBe('COMMENT')
        expect(draft).toMatchObject({completed: 1, planned: 2})
        expect(draft.body).toContain('Accessibility: timeout')
      }),
    }))

  test('escapes the reason a Reviewer did not complete', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [verified('review-performance', [])],
          incomplete: [
            {
              reviewer: 'review-accessibility',
              reason:
                'ask @octocat, see [here](https://example.com) <!-- x -->',
            },
          ],
        })
        expect(draft.body).not.toContain('@octocat,')
        expect(draft.body).not.toContain('[here](https://example.com)')
        expect(draft.body).toContain('\\<!-- x')
      }),
    }))

  test('writes one inline comment per finding, blockers first, with model prose escaped', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [
            verified('review-correctness', [BLOCKER]),
            verified('review-performance', [NICE]),
          ],
          incomplete: [],
        })
        expect(draft.comments.map(({fingerprint}) => fingerprint)).toEqual([
          BLOCKER.fingerprint,
          NICE.fingerprint,
        ])
        expect(draft.comments[0]).toMatchObject({
          path: 'src/a.ts',
          startLine: 3,
          line: 4,
          tier: 'blocker',
          reviewer: 'review-correctness',
        })
        expect(draft.comments[0]?.body).toContain('&#64;org/team')
        expect(draft.comments[0]?.body).toContain('```ts\na + b\n```')
        expect(draft.comments[0]?.body).toContain('Name the unit')
      }),
    }))

  test('lists each ADR check, and a missing one as unchecked', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [
            {
              ...verified('review-architecture', []),
              adrChecks: [
                {
                  adr: 'docs/adr/0001-a.md',
                  verdict: 'breach',
                  reason: 'It throws.',
                },
                {adr: 'docs/adr/0002-b.md', verdict: 'missing'},
              ],
            },
          ],
          incomplete: [],
        })
        expect(draft.body).toContain(
          '`docs/adr/0001-a.md` (Architecture): breach, It throws.'
        )
        expect(draft.body).toContain(
          '`docs/adr/0002-b.md` (Architecture): not checked'
        )
      }),
    }))
})

describe('Review.draftMarkdown', () => {
  test('is the body followed by every inline comment under its place', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* conclude({
          verified: [verified('review-correctness', [BLOCKER])],
          incomplete: [],
        })
        const text = Review.draftMarkdown(draft)
        expect(text.startsWith(draft.body)).toBe(true)
        expect(text).toContain('### `src/a.ts:3-4`')
        expect(text).toContain(draft.comments[0]?.body ?? 'missing')
      }),
    }))
})
