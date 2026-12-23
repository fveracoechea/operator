import type {Worktrees} from '../review-target/main.ts'
import type {Report, ReviewerPlan} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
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
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
    Layer.mock(MutationTesting, {}),
  ])
)

const FILES = [{path: 'src/a.ts', ranges: [{start: 3, end: 4}]}]

const HEAD_A = [
  'import {x} from "x"',
  '',
  'export const sum = (a, b) => a - b',
  'export const twice = n => sum(n, n)',
  'export const zero = 0',
].join('\n')

const OPINIONS = [
  '# Code quality',
  '',
  '## Name the unit',
  '',
  'Strength: principle',
  '',
  '## Prefer plain objects',
  '',
  'A plain opinion.',
].join('\n')

const PLANNED: ReviewerPlan = {
  reviewer: 'review-correctness',
  skills: [],
  docs: [],
  adrs: ['docs/adr/0001-sums.md', 'docs/adr/0002-names.md'],
}

const finding = {
  file: 'src/a.ts',
  line: 3,
  tier: 'nice-to-have',
  category: 'logic-bug',
  title: 'Wrong sum',
  problem: 'It subtracts.',
} as const

/**
 * Head and base worktrees in temporary folders, with only the files a test
 * reads.
 */
const worktrees = Effect.fn('ReviewVerifyTest.worktrees')(function* () {
  const head = yield* Files.tempFolder
  const base = yield* Files.tempFolder
  yield* Files.writeText({path: `${head}/src/a.ts`, text: `${HEAD_A}\n`})
  yield* Files.writeText({
    path: `${base}/.agents/skills/my-opinions/code-quality.md`,
    text: `${OPINIONS}\n`,
  })
  yield* Files.writeText({
    path: `${base}/.agents/skills/team-opinions/code-quality.md`,
    text: `${OPINIONS}\n`,
  })
  yield* Files.writeText({
    path: `${base}/docs/adr/0001-sums.md`,
    text: '# Sums\n',
  })
  yield* Files.writeText({path: `${base}/src/b.ts`, text: 'const b = 1\n\n'})
  const commit = Sha.make('a'.repeat(40))
  return {
    head: {path: head, commit},
    base: {path: base, commit},
  } satisfies Worktrees
})

const verify = Effect.fn('ReviewVerifyTest.verify')(function* (report: Report) {
  const review = yield* Review
  return yield* review.verify({
    reviewer: PLANNED,
    report,
    files: FILES,
    worktrees: yield* worktrees(),
  })
})

describe('Review.verify, the anchor check', () => {
  test('keeps a finding on a reviewed line with the code it anchors and a fingerprint', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({findings: [{...finding, endLine: 9}]})
        const [kept] = verified.findings
        expect(kept).toEqual({
          ...finding,
          reviewer: 'review-correctness',
          endLine: 4,
          anchor: [
            'export const sum = (a, b) => a - b',
            'export const twice = n => sum(n, n)',
          ],
          fingerprint: kept?.fingerprint ?? '',
        })
        expect(kept?.fingerprint).toMatch(/^[0-9a-f]{12}$/u)
      }),
    }))

  test('drops a nice to have off the reviewed lines and counts it', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({findings: [{...finding, line: 5}]})
        expect(verified.findings).toEqual([])
        expect(verified.outOfScope).toBe(1)
      }),
    }))

  test('moves a blocker off the reviewed lines to the nearest one, keeping the code it cited', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [{...finding, tier: 'blocker', line: 5}],
        })
        expect(verified.findings[0]).toMatchObject({
          line: 4,
          moved: true,
          anchor: ['export const zero = 0'],
        })
      }),
    }))

  test('lists a blocker in a file with no reviewed line as unanchored', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [{...finding, tier: 'blocker', file: 'src/c.ts'}],
        })
        expect(verified.findings).toEqual([])
        expect(verified.unanchored).toEqual([
          {title: 'Wrong sum', file: 'src/c.ts'},
        ])
      }),
    }))

  test('a design system gap is never a blocker', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const verified = yield* review.verify({
          reviewer: {...PLANNED, reviewer: 'review-frontend-quality'},
          report: {
            findings: [
              {...finding, tier: 'blocker', category: 'design-system-gap'},
            ],
          },
          files: FILES,
          worktrees: yield* worktrees(),
        })
        expect(verified.findings[0]?.tier).toBe('nice-to-have')
      }),
    }))
})

describe('Review.verify, the citation check', () => {
  const opinion = {
    kind: 'opinion',
    file: '.agents/skills/my-opinions/code-quality.md',
    heading: 'Name the unit',
  } as const

  test('keeps a rule whose file and heading exist in the base worktree', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [{...finding, source: opinion}],
        })
        expect(verified.findings[0]?.rule).toEqual({
          kind: 'opinion',
          label: 'Name the unit',
          path: '.agents/skills/my-opinions/code-quality.md',
        })
      }),
    }))

  test.each([
    ['a heading the file lacks', {...opinion, heading: 'Invented'}],
    ['a file the base lacks', {...opinion, file: 'docs/nope.md'}],
    ['an opinion cited as an ADR', {...opinion, kind: 'adr' as const}],
    [
      'an opinion outside my-opinions',
      {...opinion, file: '.agents/skills/team-opinions/code-quality.md'},
    ],
    [
      'a pattern in a doc',
      {kind: 'pattern' as const, file: 'docs/adr/0001-sums.md', line: 1},
    ],
    [
      'a pattern on a blank line',
      {kind: 'pattern' as const, file: 'src/b.ts', line: 2},
    ],
  ])('drops the rule and its escalation for %s', async (_, source) =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [
            {...finding, tier: 'blocker', source, escalation: 'principle'},
          ],
        })
        expect(verified.findings[0]).not.toHaveProperty('rule')
        expect(verified.findings[0]).not.toHaveProperty('escalation')
      }),
    })
  )

  test('keeps a pattern that is code at the base', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [
            {...finding, source: {kind: 'pattern', file: 'src/b.ts', line: 1}},
          ],
        })
        expect(verified.findings[0]?.rule).toEqual({
          kind: 'pattern',
          label: 'src/b.ts:1',
          path: 'src/b.ts',
        })
      }),
    }))

  test('a blocker escalates only on an opinion whose section is a principle', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const blocker = {
          ...finding,
          tier: 'blocker',
          escalation: 'principle',
        } as const
        const verified = yield* verify({
          findings: [
            {...blocker, source: opinion},
            {
              ...blocker,
              line: 4,
              source: {...opinion, heading: 'Prefer plain objects'},
            },
          ],
        })
        expect(verified.findings.map(found => found.escalation)).toEqual([
          'principle',
          undefined,
        ])
      }),
    }))
})

describe('Review.verify, the ADR checks', () => {
  test('marks each ADR the plan named that the report left out as missing', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verify({
          findings: [],
          adrChecks: [{adr: 'docs/adr/0001-sums.md', verdict: 'holds'}],
        })
        expect(verified.adrChecks).toEqual([
          {adr: 'docs/adr/0001-sums.md', verdict: 'holds'},
          {adr: 'docs/adr/0002-names.md', verdict: 'missing'},
        ])
      }),
    }))
})

describe('Review.verify in a later Round', () => {
  const OWN = FindingId.make('aaaaaaaaaaaa')
  const LATER: ReviewerPlan = {
    ...PLANNED,
    adrs: [],
    work: {_tag: 'Since', since: Sha.make('b'.repeat(40))},
    lines: [{path: 'src/a.ts', ranges: [{start: 4, end: 4}]}],
    threads: [
      {
        thread: 'PRRT_1',
        commentId: 1,
        url: 'https://github.com/o/r/pull/7#discussion_r1',
        reviewer: 'review-correctness',
        fingerprint: OWN,
        tier: 'blocker',
        title: 'Wrong sum',
        file: 'src/a.ts',
        line: 3,
        resolved: false,
      },
    ],
  }

  const verifyLater = Effect.fn('ReviewVerifyTest.verifyLater')(function* (
    report: Report
  ) {
    const review = yield* Review
    return yield* review.verify({
      reviewer: LATER,
      report,
      files: FILES,
      worktrees: yield* worktrees(),
    })
  })

  test('drops a finding on a line an earlier Round read, and moves a blocker off every added line to the nearest line changed since', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verifyLater({
          findings: [
            {...finding, tier: 'blocker'},
            {...finding, tier: 'blocker', line: 1, title: 'Bad import'},
          ],
        })
        expect(verified.earlier).toBe(1)
        expect(
          verified.findings.map(({title, line, moved}) => ({
            title,
            line,
            moved,
          }))
        ).toEqual([{title: 'Bad import', line: 4, moved: true}])
      }),
    }))

  test("keeps only the verdicts on the Reviewer's own threads", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const verified = yield* verifyLater({
          findings: [],
          verdicts: [
            {fingerprint: OWN, accepted: false, reply: 'It still subtracts.'},
            {fingerprint: FindingId.make('cccccccccccc'), accepted: true},
          ],
        })
        expect(verified.verdicts).toEqual([
          {fingerprint: OWN, accepted: false, reply: 'It still subtracts.'},
        ])
      }),
    }))
})
