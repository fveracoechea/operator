import type {LedgerPull} from './ledger.ts'

import {expect, test} from 'bun:test'
import {Effect} from 'effect'
import {TestClock} from 'effect/testing'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import fixture from '../contract/fixtures/review-markers.json' with {type: 'json'}
import {
  graphqlLogin,
  ledgerGh,
  ledgerSettings,
  searchAnswer,
} from './fixture.ts'
import {reviewLedger} from './main.ts'

interface FixturePull {
  readonly reviews: readonly {readonly state: string; readonly body: string}[]
  readonly threads: readonly {
    readonly resolved: boolean
    readonly resolvedBy?: string
    readonly comments: readonly {
      readonly author: string
      readonly body: string
    }[]
  }[]
}

function pullOf(n: number, fixturePull: FixturePull): LedgerPull {
  const url = `https://github.com/terzo-ai/cerebro/pull/${n}`
  return {
    repo: 'terzo-ai/cerebro',
    url,
    author: fixture.author,
    merged: true,
    closed: true,
    reviews: fixturePull.reviews.map((review, index) => ({
      author: fixture.bot,
      state: review.state,
      submittedAt: `2026-11-0${index + 1}T00:00:00Z`,
      body: review.body,
    })),
    threads: fixturePull.threads.map((thread, index) => ({
      url: `${url}#discussion_r${index}`,
      resolved: thread.resolved,
      ...(thread.resolvedBy === undefined
        ? {}
        : {resolvedBy: graphqlLogin(thread.resolvedBy)}),
      comments: thread.comments.map((comment, at) => ({
        author: comment.author,
        body: comment.body,
        url: `${url}#discussion_r${index}-${at}`,
      })),
    })),
    labeled: [],
  }
}

const counted = Effect.gen(function* () {
  yield* TestClock.setTime(Date.parse('2026-11-16T06:35:00Z'))
  const gh = ledgerGh({
    graphql: () => ({
      body: searchAnswer([
        pullOf(1, fixture.reviewed),
        pullOf(2, fixture.refused),
      ]),
    }),
  })
  return yield* reviewLedger({publish: false}).pipe(
    ledgerSettings({gh, settings: {BOT_LOGIN: fixture.bot}})
  )
})

test("the ledger counts each finding the poster wrote by its reviewer and category, with the outcome its author's answer gave it", async () => {
  const {reviewers} = await EffectTest.run({
    layer: Skills.layer,
    effect: counted,
  })
  expect(reviewers).toEqual([
    {
      reviewer: 'review-architecture',
      category: 'misplaced-code',
      rule: true,
      findings: 1,
      fixed: 0,
      disputed: 1,
      ignored: 0,
    },
    {
      reviewer: 'review-correctness',
      category: 'logic-bug',
      rule: false,
      findings: 1,
      fixed: 1,
      disputed: 0,
      ignored: 0,
    },
    {
      reviewer: 'review-performance',
      category: 'render-work',
      rule: true,
      findings: 1,
      fixed: 0,
      disputed: 0,
      ignored: 1,
    },
  ])
})

test('the ledger counts the disputed opinion and the existing pattern that the findings cite, and only the opinion is an operator rule', async () => {
  const {records} = await EffectTest.run({layer: Skills.layer, effect: counted})
  expect(
    records.map(record => ({
      key: record.key,
      kind: record.kind,
      operator: record.operator,
      fixed: record.fixed.length,
      disputed: record.disputed.length,
      forAuthor: record.forAuthor,
    }))
  ).toEqual([
    {
      key: 'fveracoechea/operator/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
      kind: 'opinion',
      operator: true,
      fixed: 0,
      disputed: 1,
      forAuthor: 0,
    },
    {
      key: 'terzo-ai/cerebro/src/view.tsx#L1',
      kind: 'pattern',
      operator: false,
      fixed: 0,
      disputed: 0,
      forAuthor: 0,
    },
  ])
})

test('the ledger counts the two rounds of the reviewed pull request, and no round for a refusal', async () => {
  const {rounds} = await EffectTest.run({layer: Skills.layer, effect: counted})
  expect(rounds).toMatchObject({
    pulls: 1,
    rounds: {median: 2, p90: 2},
    approved: 0,
    disputes: 1,
  })
})
