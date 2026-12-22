import type {MarkerRule} from '../../src/modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {FindingId, Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {BOT, answer, pull, thread} from './fixture.ts'
import {ledgerOf} from './ledger.ts'
import {linkedOnly, ruleLinks} from './rules.ts'

const CEREBRO = 'terzo-ai/cerebro'

/** The rule each cited rule resolves to, read from threads the bot opened. */
function placed(rules: readonly MarkerRule[]) {
  return Effect.gen(function* () {
    const threads = yield* Effect.forEach(rules, (rule, index) =>
      Effect.map(
        Review.findingMarker({
          reviewer: 'review-architecture',
          fingerprint: FindingId.make(String(index).padStart(12, 'a')),
          tier: 'blocker',
          title: 'A finding',
          rule,
        }),
        marker =>
          thread(index + 1, {
            comments: [
              {author: BOT, body: `**A finding**\n\n${marker}`, url: ''},
            ],
          })
      )
    )
    const links = yield* ruleLinks([pull(1, threads)])
    return rules.map(rule => links({rule, repo: CEREBRO}))
  })
}

describe('place the rule a Round cites by its file at the base', () => {
  test('an operator skill in an Agent Directory keys as the file in operator, linked on main', async () => {
    const [opinion, skill] = await EffectTest.run({
      layer: Skills.layer,
      effect: placed([
        {
          kind: 'opinion',
          label: 'Ship the finished use case from the module that owns it',
          path: '.agents/skills/engineering-opinions/architecture.md',
        },
        {
          kind: 'skill',
          label: 'deep-modules',
          path: '.claude/skills/deep-modules/SKILL.md',
        },
      ]),
    })
    expect(opinion).toEqual({
      key: 'fveracoechea/operator/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
      url: 'https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
      repo: 'fveracoechea/operator',
    })
    expect(skill?.key).toBe(
      'fveracoechea/operator/skills/tooling/deep-modules/SKILL.md#deep-modules'
    )
  })

  test("a project's own file keys in the project, as the old poster's link to the base commit did", async () => {
    const [pattern, span, adr, whole, ownSkill] = await EffectTest.run({
      layer: Skills.layer,
      effect: placed([
        {kind: 'pattern', label: 'src/view.tsx:1', path: 'src/view.tsx'},
        {kind: 'pattern', label: 'src/view.tsx:3-5', path: 'src/view.tsx'},
        {
          kind: 'adr',
          label: 'Errors are values',
          path: 'docs/adr/0004-errors.md',
        },
        {
          kind: 'adr',
          label: 'docs/adr/0004-errors.md',
          path: 'docs/adr/0004-errors.md',
        },
        {
          kind: 'skill',
          label: 'Billing',
          path: '.claude/skills/cerebro-billing/SKILL.md',
        },
      ]),
    })
    expect(pattern).toEqual({
      key: 'terzo-ai/cerebro/src/view.tsx#L1',
      url: 'https://github.com/terzo-ai/cerebro/blob/HEAD/src/view.tsx#L1',
      repo: CEREBRO,
    })
    expect(span?.key).toBe('terzo-ai/cerebro/src/view.tsx#L3-L5')
    expect(adr?.key).toBe(
      'terzo-ai/cerebro/docs/adr/0004-errors.md#errors-are-values'
    )
    expect(whole?.key).toBe('terzo-ai/cerebro/docs/adr/0004-errors.md')
    expect(ownSkill?.key).toBe(
      'terzo-ai/cerebro/.claude/skills/cerebro-billing/SKILL.md#billing'
    )
  })

  test("a project's skill with an operator skill's name keys in the project, for a file operator's skill does not hold", async () => {
    const [own] = await EffectTest.run({
      layer: Skills.layer,
      effect: placed([
        {
          kind: 'skill',
          label: 'Invoices',
          path: '.claude/skills/deep-modules/invoices.md',
        },
      ]),
    })
    expect(own).toEqual({
      key: 'terzo-ai/cerebro/.claude/skills/deep-modules/invoices.md#invoices',
      url: 'https://github.com/terzo-ai/cerebro/blob/HEAD/.claude/skills/deep-modules/invoices.md#invoices',
      repo: CEREBRO,
    })
  })

  test('a best practice names no file, so the ledger counts it under no rule', async () => {
    const [practice] = await EffectTest.run({
      layer: Skills.layer,
      effect: placed([{kind: 'best-practice', label: 'best practice'}]),
    })
    expect(practice).toBeUndefined()
  })
})

describe('place the rule a marker of the old poster links', () => {
  test('the key is the linked repository and file without the ref', () => {
    expect(
      linkedOnly({
        rule: {
          kind: 'adr',
          label: 'docs/adr/0004-errors.md',
          url: 'https://github.com/terzo-ai/cerebro/blob/abc123/docs/adr/0004%20errors.md',
        },
        repo: CEREBRO,
      })
    ).toEqual({
      key: 'terzo-ai/cerebro/docs/adr/0004 errors.md',
      url: 'https://github.com/terzo-ai/cerebro/blob/abc123/docs/adr/0004%20errors.md',
      repo: CEREBRO,
    })
  })
})

describe('count one rule across the cutover', () => {
  test("the old poster's marker and a Round's marker of one operator opinion make one record", async () => {
    const label = 'Ship the finished use case from the module that owns it'
    const file = 'skills/tooling/engineering-opinions/architecture.md'
    const anchor = '#ship-the-finished-use-case-from-the-module-that-owns-it'
    const rules: readonly MarkerRule[] = [
      {
        kind: 'opinion',
        label,
        url: `https://github.com/fveracoechea/operator/blob/0123abc/${file}${anchor}`,
      },
      {
        kind: 'opinion',
        label,
        path: '.claude/skills/engineering-opinions/architecture.md',
      },
    ]
    const records = await EffectTest.run({
      layer: Skills.layer,
      effect: Effect.gen(function* () {
        const pulls = yield* Effect.forEach(rules, (rule, index) =>
          Effect.map(
            Review.findingMarker({
              reviewer: 'review-architecture',
              fingerprint: FindingId.make(String(index).padStart(12, 'a')),
              tier: 'blocker',
              title: 'A finding',
              rule,
            }),
            marker =>
              pull(index + 1, [
                thread(index + 1, {
                  comments: [
                    {author: BOT, body: `**A finding**\n\n${marker}`, url: ''},
                    answer('fixed'),
                  ],
                }),
              ])
          )
        )
        return ledgerOf(pulls, BOT, yield* ruleLinks(pulls))
      }),
    })
    expect(
      records.map(record => ({key: record.key, fixed: record.fixed.length}))
    ).toEqual([{key: `fveracoechea/operator/${file}${anchor}`, fixed: 2}])
  })
})
