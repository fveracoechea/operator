import type {EarlierRound, PullState, RoundThread} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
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
    Layer.mock(GitHub, {}),
    Git.layer,
  ])
)

/**
 * A repo whose `first` commit adds `a.ts` lines 2-3 and `b.ts`, an ADR and a
 * workflow, and whose `second` commit changes `a.ts` line 3 and adds line 4.
 */
const repo = Effect.gen(function* () {
  const cwd = yield* GitTest.repo([
    'mkdir -p docs/adr .github/workflows',
    "printf 'a1\\n' > a.ts",
    "printf '# ADR\\n\\n## Status\\n\\nProposed\\n' > docs/adr/0001-x.md",
    'git add -A',
    'git commit -q -m base',
    'git tag base',
    "printf 'a1\\na2\\na3\\n' > a.ts",
    "printf 'b1\\n' > b.ts",
    "printf '# ADR\\n\\n## Status\\n\\nAccepted\\n' > docs/adr/0001-x.md",
    "printf 'on: push\\n' > .github/workflows/ci.yml",
    'git add -A',
    'git commit -q -m first',
    'git tag first',
    "printf 'a1\\na2\\nA3\\na4\\n' > a.ts",
    'git add -A',
    'git commit -q -m second',
  ])
  function sha(rev: string) {
    return GitTest.shell({cwd, script: `git rev-parse ${rev}`}).pipe(
      Effect.map(value => Sha.make(value))
    )
  }
  return {
    cwd,
    base: yield* sha('base'),
    first: yield* sha('first'),
    second: yield* sha('HEAD'),
  }
})

function round(commit: Sha, reviewers: EarlierRound['marker']['reviewers']) {
  return {
    id: 1,
    state: 'CHANGES_REQUESTED',
    marker: {round: 1, commit, reviewers, openBlockers: 1},
  }
}

function openThread(reviewer: string): RoundThread {
  return {
    thread: 'PRRT_1',
    commentId: 1,
    url: 'https://github.com/o/r/pull/7#discussion_r1',
    reviewer,
    fingerprint: FindingId.make('aaaaaaaaaaaa'),
    tier: 'blocker',
    title: 'Sum subtracts',
    file: 'a.ts',
    line: 2,
    resolved: false,
  }
}

function stateOf(
  rounds: readonly EarlierRound[],
  threads: readonly RoundThread[] = []
): PullState {
  return {rounds, refusals: [], threads, labels: [], ownLabel: false}
}

const FILES = [
  {path: 'a.ts', ranges: [{start: 2, end: 4}]},
  {path: 'b.ts', ranges: [{start: 1, end: 1}]},
]

describe('Review.planRound', () => {
  test('a first Round is a full review of every added line, with its fixed triggers', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, second} = yield* repo
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {},
          state: stateOf([]),
          head: second,
          base,
        })
        expect(plan.round).toEqual({
          round: 1,
          triggers: [
            {path: '.github/workflows/ci.yml', reason: 'changes a workflow'},
            {path: 'docs/adr/0001-x.md', reason: "changes an ADR's status"},
          ],
          skipped: [],
        })
        expect(plan.reviewers).toHaveLength(5)
        for (const reviewer of plan.reviewers) {
          expect(reviewer.work).toEqual({_tag: 'Full'})
          expect(reviewer.lines).toEqual(FILES)
        }
      }),
    }))

  test('a later Round reads the lines changed since each Reviewer last read, and a failed Reviewer owes its full review', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, first, second} = yield* repo
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {},
          state: stateOf(
            [
              round(first, {
                'review-correctness': 'findings',
                'review-performance': 'passed',
                'review-accessibility': 'failed',
              }),
            ],
            [openThread('review-correctness')]
          ),
          head: second,
          base,
        })
        const byId = Object.fromEntries(
          plan.reviewers.map(reviewer => [reviewer.reviewer, reviewer])
        )
        expect(plan.round?.round).toBe(2)
        expect(byId['review-correctness']).toMatchObject({
          work: {_tag: 'Since', since: first},
          lines: [{path: 'a.ts', ranges: [{start: 3, end: 4}]}],
          threads: [openThread('review-correctness')],
        })
        expect(byId['review-performance']).toMatchObject({
          work: {_tag: 'Since', since: first},
          lines: [{path: 'a.ts', ranges: [{start: 3, end: 4}]}],
          threads: [],
        })
        expect(byId['review-accessibility']).toMatchObject({
          work: {_tag: 'Full'},
          lines: FILES,
        })
      }),
    }))

  test('a Reviewer with no line to read and no thread to judge is skipped, and one with a thread still runs', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, second} = yield* repo
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {},
          state: stateOf(
            [
              round(second, {
                'review-correctness': 'findings',
                'review-performance': 'passed',
              }),
            ],
            [openThread('review-correctness')]
          ),
          head: second,
          base,
        })
        expect(plan.round?.skipped).toEqual(['review-performance'])
        expect(plan.reviewers.map(({reviewer}) => reviewer)).toEqual([
          'review-correctness',
          'review-frontend-quality',
          'review-architecture',
          'review-accessibility',
        ])
      }),
    }))

  test('a Reviewer whose last read commit a force push left out of the history reviews every added line', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, second} = yield* repo
        const aside = yield* GitTest.shell({
          cwd,
          script: "git commit-tree 'first^{tree}' -p base -m aside",
        }).pipe(Effect.map(value => Sha.make(value)))
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {},
          state: stateOf([round(aside, {'review-correctness': 'passed'})]),
          head: second,
          base,
        })
        expect(plan.reviewers[0]).toMatchObject({
          reviewer: 'review-correctness',
          work: {_tag: 'Whole', since: aside},
          lines: FILES,
        })
      }),
    }))

  test('a Reviewer whose last read commit is gone reviews every added line', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, second} = yield* repo
        const gone = Sha.make('dead'.repeat(10))
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {},
          state: stateOf([round(gone, {'review-correctness': 'passed'})]),
          head: second,
          base,
        })
        expect(plan.reviewers[0]).toMatchObject({
          reviewer: 'review-correctness',
          work: {_tag: 'Whole', since: gone},
          lines: FILES,
        })
      }),
    }))

  test('mutation testing starts at the newest Round where it passed, and at the base once that commit is gone', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, first, second} = yield* repo
        const review = yield* Review
        function planWith(rounds: readonly EarlierRound[]) {
          return review.planRound({
            cwd,
            files: FILES,
            settings: {'mutation-testing': true},
            state: stateOf(rounds),
            head: second,
            base,
          })
        }
        const passed = {
          ...round(first, {}),
          marker: {
            ...round(first, {}).marker,
            mutation: 'passed' as const,
            mutationSelection: 'focused' as const,
          },
        }
        const survived = {
          ...round(second, {}),
          id: 2,
          marker: {
            ...round(second, {}).marker,
            round: 2,
            mutation: 'survivors' as const,
          },
        }
        const later = yield* planWith([passed, survived])
        expect(later.round?.mutationSince).toBe(first)
        const gone = Sha.make('dead'.repeat(10))
        const pushed = yield* planWith([
          {...passed, marker: {...passed.marker, commit: gone}},
        ])
        expect(pushed.round).not.toHaveProperty('mutationSince')
        const never = yield* planWith([survived])
        expect(never.round).not.toHaveProperty('mutationSince')
      }),
    }))

  test('mutation testing starts at the base again once a test changed since the Round where it passed', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, base, second} = yield* repo
        const weakened = yield* GitTest.shell({
          cwd,
          script: [
            "printf 'a5\\n' >> a.ts",
            "printf 'test.skip\\n' > a.test.ts",
            'git add -A',
            'git commit -q -m weaken',
            'git rev-parse HEAD',
          ].join('\n'),
        }).pipe(Effect.map(value => Sha.make(value)))
        const review = yield* Review
        const plan = yield* review.planRound({
          cwd,
          files: FILES,
          settings: {'mutation-testing': true},
          state: stateOf([
            {
              ...round(second, {}),
              marker: {
                ...round(second, {}).marker,
                mutation: 'passed',
                mutationSelection: 'focused',
              },
            },
          ]),
          head: weakened,
          base,
        })
        expect(plan.round).not.toHaveProperty('mutationSince')
      }),
    }))
})
