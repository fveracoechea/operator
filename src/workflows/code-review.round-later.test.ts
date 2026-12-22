import type {Seed} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'
import type {RoundContext} from '../modules/review/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schema} from 'effect'

import {
  ALL_PASSED,
  BLOCKER,
  botRound,
  conversationOf,
  reviewsIn,
  roundLayer,
  roundOf,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {pulled} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Sha} from '../modules/git/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

interface RunRoundInput {
  readonly cwd: string
  readonly round: RoundContext
  readonly steps?: readonly string[]
}

/** Runs the code-review Workflow as a Round on pull request 7 of `cwd`. */
function runRound(input: RunRoundInput) {
  const {cwd, round, steps} = input
  return runSelected({
    definition: CodeReview,
    input: {target: {_tag: 'PullRequest', number: 7}, round},
    cwd,
    ...(steps === undefined ? {} : {steps}),
  })
}

/**
 * A clone where pull request 7 adds `a.ts` lines 2 and 3 in its first commit,
 * tagged `first`, and line 4 in its second.
 */
const twoCommits = GitTest.clone([
  'mkdir -p .github',
  "printf '{}' > .github/agent-review.json",
  "printf 'a1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'a1\\na2\\na3\\n' > a.ts",
  'git add -A',
  'git commit -q -m first',
  'git tag first',
  "printf 'a1\\na2\\na3\\na4\\n' > a.ts",
  'git add -A',
  'git commit -q -m second',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

describe('a later Round', () => {
  test('a later Round posts a new finding only on a line changed since its Reviewer last read', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    const seed: Seed = {}
    await EffectTest.runLive({
      layer: roundLayer({
        calls,
        writes,
        seed,
        scripts: {
          'correctness-reviewer': {
            findings: [
              {...BLOCKER, line: 2, title: 'Old line'},
              {...BLOCKER, line: 4, title: 'New line'},
            ],
          },
        },
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* twoCommits
        const tagged = yield* GitTest.shell({
          cwd,
          script: 'git rev-parse first',
        })
        const first = Sha.make(tagged)
        const earlier = yield* botRound({
          id: 1,
          state: 'COMMENTED',
          marker: {
            round: 1,
            commit: first,
            reviewers: ALL_PASSED,
            openBlockers: 0,
            run: 7001,
          },
        })
        seed.current = conversationOf({reviews: [earlier]})
        yield* runRound({cwd, round: roundOf(7002)})
        const correctness = calls.find(
          ({agent}) => agent === 'correctness-reviewer'
        )
        expect(correctness?.prompt).toContain('- `a.ts`: lines 4')
        const [review] = reviewsIn(writes)
        expect(
          review?.comments.map(
            ({body}) => Option.getOrThrow(Review.readFindingMarker(body)).title
          )
        ).toEqual(['New line'])
        expect(review?.body).toContain(
          'Correctness: 1 finding on lines an earlier Round already reviewed'
        )
      }),
    })
  })
})

describe('the settings a CI caller sets', () => {
  test('a CI input wins over the file, and the run writes a warning for the caller to annotate', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const writes: TestWrite[] = []
    await EffectTest.runLive({
      layer: roundLayer({calls, writes}),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CodeReview,
            input: {
              target: {_tag: 'PullRequest', number: 7},
              round: roundOf(7001),
              ci: {'project-context': 'A calculator for invoices.'},
            },
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        const correctness = calls.find(
          ({agent}) => agent === 'correctness-reviewer'
        )
        expect(correctness?.prompt).toContain(
          'Project context: A calculator for invoices.'
        )
        const warnings = yield* GitTest.shell({
          cwd,
          script: `cat ${run.folder}/warnings.txt`,
        })
        expect(warnings).toBe(
          'project-context is set as a CI input, which wins over .github/agent-review.json at the base. Move it into the file.'
        )
      }),
    })
  })

  test('a Round input on a working tree, or with --post, does not decode', () => {
    const decode = Schema.decodeUnknownOption(CodeReview.input)
    expect(
      decode({target: {_tag: 'WorkingTree'}, round: roundOf(7001)})
    ).toEqual(Option.none())
    expect(
      decode({
        target: {_tag: 'PullRequest', number: 7},
        round: roundOf(7001),
        post: true,
      })
    ).toEqual(Option.none())
  })

  test('a CI caller sets only the settings a frozen input names, so it cannot override the gate, the ADRs or a Reviewer', () => {
    const decode = Schema.decodeUnknownOption(CodeReview.input)
    const decoded = decode({
      target: {_tag: 'PullRequest', number: 7},
      round: roundOf(7001),
      ci: {
        'mutation-testing': true,
        gate: {commands: []},
        adrs: {},
        reviewers: [],
        'review-correctness': {skills: []},
      },
    })
    expect(Option.map(decoded, ({ci}) => ci)).toEqual(
      Option.some({'mutation-testing': true})
    )
  })
})
