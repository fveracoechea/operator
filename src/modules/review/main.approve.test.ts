import type {
  IncompleteReviewer,
  Mutation,
  Verified,
  VerifiedFinding,
} from './main.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {TestTerminal} from '../../fixtures/test-terminal.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {FindingId, Review} from './main.ts'

const layer = Layer.mergeAll(
  Review.layerNoDeps.pipe(
    Layer.provide([
      Layer.mock(AgentHost, {}),
      Layer.mock(CommentSicko, {}),
      Layer.mock(ReviewTarget, {}),
      Layer.mock(Git, {}),
      Layer.mock(MutationTesting, {}),
      Layer.mock(GitHub, {}),
    ])
  ),
  BunServices.layer,
  TestTerminal.layer()
)

const BLOCKER: VerifiedFinding = {
  reviewer: 'review-correctness',
  fingerprint: FindingId.make('bbbbbbbbbbbb'),
  file: 'src/a.ts',
  line: 3,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts',
  problem: 'It returns a - b.',
  anchor: ['export const sum = (a, b) => a - b'],
}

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

function verified(
  reviewer: Verified['reviewer'],
  findings: readonly VerifiedFinding[]
): Verified {
  return {reviewer, findings, outOfScope: 0, unanchored: [], adrChecks: []}
}

/** A draft with one blocker and one nice to have from two Reviewers. */
const draftOf = Effect.fn('ReviewApproveTest.draftOf')(function* (
  incomplete: readonly IncompleteReviewer[]
) {
  const review = yield* Review
  return yield* review.conclude({
    verified: [
      verified('review-correctness', [BLOCKER]),
      verified('review-performance', [NICE]),
    ],
    incomplete,
  })
})

describe('Review.approve with a decision', () => {
  test('keeps the findings it names, drops the rest, and approves once no blocker is left', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('APPROVE')
        expect(approved.comments.map(({fingerprint}) => fingerprint)).toEqual([
          NICE.fingerprint,
        ])
        expect(approved.body).toContain('0 blockers and 1 nice to have')
        expect(approved.body).not.toContain('Sum subtracts')
      }),
    }))

  test('replaces the text of an edited finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {
            keep: [BLOCKER.fingerprint, NICE.fingerprint],
            edits: [{id: BLOCKER.fingerprint, body: 'Use a + b.'}],
          },
        })
        expect(approved.event).toBe('REQUEST_CHANGES')
        expect(approved.comments.map(({body}) => body)).toEqual([
          'Use a + b.',
          draft.comments[1]?.body,
        ])
      }),
    }))

  test('takes the event from the decision, then from --event, then from the blockers', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        const review = yield* Review
        const keepAll = [BLOCKER.fingerprint, NICE.fingerprint]
        const decided = yield* review.approve({
          draft,
          event: 'APPROVE',
          decision: {keep: keepAll, event: 'COMMENT'},
        })
        const flagged = yield* review.approve({
          draft,
          event: 'APPROVE',
          decision: {keep: keepAll},
        })
        const fallback = yield* review.approve({
          draft,
          decision: {keep: keepAll},
        })
        expect([decided.event, flagged.event, fallback.event]).toEqual([
          'COMMENT',
          'APPROVE',
          'REQUEST_CHANGES',
        ])
        expect(flagged.body.startsWith('## ✅ Approve')).toBe(true)
      }),
    }))

  test('only comments by default when a Reviewer did not complete', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([
          {reviewer: 'review-accessibility', reason: 'timeout'},
        ])
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('COMMENT')
        expect(approved.body).toContain('Accessibility: timeout')
      }),
    }))

  test('approves by default when only the opt-in Reviewer did not complete', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([
          {reviewer: 'comment-sicko', reason: 'timeout'},
        ])
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('APPROVE')
        expect(approved.body).toContain('Comment Sicko: timeout')
      }),
    }))

  test('only comments by default when the opt-in Reviewer and one of the five did not complete', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([
          {reviewer: 'comment-sicko', reason: 'timeout'},
          {reviewer: 'review-accessibility', reason: 'timeout'},
        ])
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('COMMENT')
      }),
    }))

  test('fails on a finding id the draft does not hold, or an edit of a dropped finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        const review = yield* Review
        const unknown = yield* review
          .approve({draft, decision: {keep: [FindingId.make('cccccccccccc')]}})
          .pipe(Effect.flip)
        const dropped = yield* review
          .approve({
            draft,
            decision: {
              keep: [NICE.fingerprint],
              edits: [{id: BLOCKER.fingerprint, body: 'x'}],
            },
          })
          .pipe(Effect.flip)
        expect(unknown).toMatchObject({_tag: 'Review.InvalidDecision'})
        expect(unknown.message).toContain('cccccccccccc')
        expect(dropped).toMatchObject({_tag: 'Review.InvalidDecision'})
        expect(dropped.message).toContain(BLOCKER.fingerprint)
      }),
    }))
})

describe('Review.approve in the terminal', () => {
  test('asks to keep, drop or edit each finding, then for the event', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputText('Use a + b.\n')
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        const review = yield* Review
        const approved = yield* review.approve({draft})
        const shown = (yield* TestTerminal.output).join('')
        expect(approved.comments.map(({body}) => body)).toEqual(['Use a + b.'])
        expect(approved.event).toBe('REQUEST_CHANGES')
        expect(shown).toContain('src/a.ts:3')
        expect(shown).toContain('Sum subtracts')
        expect(shown).toContain('src/list.ts:7')
      }),
    }))

  test('offers the event the kept findings call for first', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        const review = yield* Review
        const approved = yield* review.approve({draft})
        expect(approved.comments.map(({fingerprint}) => fingerprint)).toEqual([
          NICE.fingerprint,
        ])
        expect(approved.event).toBe('APPROVE')
      }),
    }))

  test('fails with ApprovalQuit when the developer quits', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* draftOf([])
        yield* TestTerminal.inputKey('escape')
        const review = yield* Review
        const error = yield* review.approve({draft}).pipe(Effect.flip)
        expect(error._tag).toBe('Review.ApprovalQuit')
      }),
    }))
})

const SURVIVOR = 'src/a.ts:3: survived: ArithmeticOperator: `a - b` to `a + b`'

const MUTATION: Mutation = {
  shards: 2,
  survivors: [],
  untested: [],
  notTested: [],
  incomplete: [],
}

/** A draft with one blocker and one nice to have, and mutation testing. */
const mutatedDraftOf = Effect.fn('ReviewApproveTest.mutatedDraftOf')(function* (
  mutation: Mutation
) {
  const review = yield* Review
  return yield* review.conclude({
    verified: [
      verified('review-correctness', [BLOCKER]),
      verified('review-performance', [NICE]),
    ],
    incomplete: [],
    mutation,
  })
})

describe('Review.approve, with mutation testing', () => {
  test('dropping the last blocker leaves advisory survivors visible without requesting changes', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* mutatedDraftOf({
          ...MUTATION,
          advisory: true,
          survivors: [SURVIVOR],
        })
        expect(draft.event).toBe('REQUEST_CHANGES')
        const review = yield* Review
        const approved = yield* review.approve({draft, decision: {keep: []}})
        expect(approved.event).toBe('APPROVE')
        expect(approved.body).toContain(SURVIVOR)
      }),
    }))

  test('still requests changes when only a survivor is left, and shows the row', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* mutatedDraftOf({
          ...MUTATION,
          survivors: [SURVIVOR],
        })
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('REQUEST_CHANGES')
        expect(approved.body).toContain(
          '0 blockers and 1 nice to have from 2 of 2 Reviewers, and 1 mutation survivor to kill.'
        )
        expect(approved.body).toContain('🧬 Mutation testing: 1 survivor.')
        expect(approved.body).toContain(SURVIVOR)
      }),
    }))

  test('only comments when a shard did not complete, since it may hide a survivor', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* mutatedDraftOf({
          ...MUTATION,
          incomplete: [{shard: 2, reason: 'the install failed'}],
        })
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('COMMENT')
        expect(approved.body).toContain(
          '⚠️ Mutation testing shard 2 of 2 did not complete: the install failed.'
        )
      }),
    }))

  test('approves when every shard completed with no survivor', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const draft = yield* mutatedDraftOf(MUTATION)
        const review = yield* Review
        const approved = yield* review.approve({
          draft,
          decision: {keep: [NICE.fingerprint]},
        })
        expect(approved.event).toBe('APPROVE')
        expect(approved.body).toContain('🧬 Mutation testing: 0 survivors.')
      }),
    }))
})
