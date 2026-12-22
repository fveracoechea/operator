import type {RunInput} from '../../src/modules/agent-host/main.ts'
import type {ReportSchema} from '../../src/modules/domain-specific-agents/main.ts'
import type {Conversation, TestWrite} from '../../src/modules/github/main.ts'
import type {LedgerPull} from './ledger.ts'

import {expect, test} from 'bun:test'
import {Effect} from 'effect'
import {TestClock} from 'effect/testing'

import {
  roundLayer,
  roundOf,
  runSelected,
} from '../../src/fixtures/code-review-round.ts'
import {AUTHOR, BOT} from '../../src/fixtures/review-markers.ts'
import {EffectTest} from '../../src/lib/effect-test.ts'
import {GitTest} from '../../src/lib/git-test.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {CodeReview} from '../../src/workflows/code-review.ts'
import {
  graphqlLogin,
  ledgerGh,
  ledgerSettings,
  searchAnswer,
} from './fixture.ts'
import {reviewLedger} from './main.ts'

const OPINION = 'Ship the finished use case from the module that owns it'

/**
 * A clone whose base installs operator's architecture opinions, as
 * `sync-skills` does, and where pull request 7 adds `sum` to `a.ts` and adds
 * `b.tsx`.
 */
const pulled = GitTest.clone([
  'mkdir -p .github .claude/skills/engineering-opinions',
  "printf '{}' > .github/agent-review.json",
  `printf '# Architecture\\n\\n## ${OPINION}\\n\\nStrength: principle\\n' > .claude/skills/engineering-opinions/architecture.md`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const a = 1\\nexport const sum = (x, y) => x - y\\n' > a.ts",
  "printf 'export const B = () => null\\n' > b.tsx",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

const SCRIPTS = {
  'correctness-reviewer': {
    findings: [
      {
        file: 'a.ts',
        line: 2,
        tier: 'blocker',
        category: 'logic-bug',
        title: 'Sum subtracts',
        problem: 'It returns x - y.',
      },
    ],
  },
  'architecture-reviewer': {
    findings: [
      {
        file: 'b.tsx',
        line: 1,
        tier: 'blocker',
        category: 'misplaced-code',
        title: 'Caller assembles the view',
        problem: 'The caller builds what the module should own.',
        source: {
          kind: 'opinion',
          file: '.claude/skills/engineering-opinions/architecture.md',
          heading: OPINION,
        },
      },
    ],
  },
}

/** The author's answer in a thread, in the form the Round body asks for. */
function answered(conversation: Conversation, kinds: readonly string[]) {
  return {
    ...conversation,
    threads: conversation.threads.map((thread, index) => ({
      ...thread,
      comments: [
        ...thread.comments,
        {
          id: 800 + index,
          author: AUTHOR,
          body: `Done.\n\n<!-- agent-review:answer ${kinds[index] ?? 'answered'} -->`,
          url: `${thread.comments[0]?.url ?? ''}-answer`,
        },
      ],
    })),
  }
}

/** The pull request as the ledger's search reads it, in GraphQL logins. */
function ledgerPullOf(conversation: Conversation): LedgerPull {
  const url = 'https://github.com/terzo-ai/cerebro/pull/7'
  return {
    repo: 'terzo-ai/cerebro',
    url,
    author: AUTHOR,
    merged: true,
    closed: true,
    reviews: conversation.reviews.map(review => ({
      author: review.author,
      state: review.state,
      submittedAt: '2026-11-10T10:00:00Z',
      body: review.body,
    })),
    threads: conversation.threads.map(thread => ({
      url: thread.comments[0]?.url ?? url,
      resolved: thread.resolved,
      ...(thread.resolvedBy === undefined
        ? {}
        : {resolvedBy: graphqlLogin(thread.resolvedBy)}),
      comments: thread.comments.map(comment => ({
        author: comment.author,
        body: comment.body,
        url: comment.url,
      })),
    })),
    labeled: [],
  }
}

test("the ledger counts the markers the code-review Workflow posts, with each author's answer, and keys a cited operator opinion as the old poster's marker did", async () => {
  const calls: RunInput<ReportSchema>[] = []
  const writes: TestWrite[] = []
  const posted = await EffectTest.runLive({
    layer: roundLayer({calls, writes, scripts: SCRIPTS}),
    effect: Effect.gen(function* () {
      const cwd = yield* pulled
      yield* runSelected({
        definition: CodeReview,
        input: {target: {_tag: 'PullRequest', number: 7}, round: roundOf(7001)},
        cwd,
      })
      const github = yield* GitHub
      return yield* github.conversation({cwd, number: 7, bot: BOT})
    }),
  })
  expect(posted.threads).toHaveLength(2)
  const pull = ledgerPullOf(answered(posted, ['fixed c0ffee5', 'disputed']))

  const counted = await EffectTest.run({
    layer: Skills.layer,
    effect: Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse('2026-11-16T06:35:00Z'))
      const gh = ledgerGh({graphql: () => ({body: searchAnswer([pull])})})
      return yield* reviewLedger({publish: false}).pipe(
        ledgerSettings({gh, settings: {BOT_LOGIN: BOT}})
      )
    }),
  })

  expect(counted.reviewers).toEqual([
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
  ])
  expect(
    counted.records.map(record => ({
      key: record.key,
      kind: record.kind,
      label: record.label,
      url: record.url,
      operator: record.operator,
      disputed: record.disputed.length,
    }))
  ).toEqual([
    {
      key: 'fveracoechea/operator/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
      kind: 'opinion',
      label: OPINION,
      url: 'https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
      operator: true,
      disputed: 1,
    },
  ])
  expect(counted.rounds).toMatchObject({pulls: 1, rounds: {median: 1, p90: 1}})
})
