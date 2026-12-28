import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {Checks, PostReviewInput} from '../modules/github/main.ts'
import type {Decision} from '../modules/review/main.ts'

import {BunServices} from '@effect/platform-bun'
import {Effect, Layer, Schema} from 'effect'

import {GitTest} from '../lib/git-test.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git, Sha} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {TestTerminal} from './test-terminal.ts'

const BLOCKER = {
  file: 'a.ts',
  line: 2,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts',
  problem: 'It returns a - b.',
}

const NICE = {
  file: 'b.tsx',
  line: 1,
  tier: 'nice-to-have',
  category: 'collection-work',
  title: 'Scan in a loop',
  problem: 'It scans the list per item.',
}

interface HostInput {
  readonly calls: RunInput<ReportSchema>[]
  readonly clean?: boolean
}

/**
 * A host with no model: the correctness Reviewer reports a blocker and the
 * performance Reviewer a nice to have, or nobody reports anything when clean.
 */
function host(input: HostInput) {
  const {calls, clean = false} = input
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        calls.push(run)
        const findings = clean
          ? []
          : ({
              'correctness-reviewer': [BLOCKER],
              'performance-reviewer': [NICE],
            }[run.agent] ?? [])
        return yield* Schema.decodeEffect(run.report)({findings}).pipe(
          Effect.orDie
        )
      }),
  })
}

export interface LayerInput extends HostInput {
  readonly posted: PostReviewInput[]
  readonly viewer?: string
  readonly checks?: Checks
  readonly testing?: Layer.Layer<MutationTesting>
}

/**
 * GitHub with pull request 7, whose head is the one origin holds when it is
 * asked, so a push after the review moves it; checks the test sets decide for
 * any commit.
 */
function githubWith(input: LayerInput) {
  const {posted, viewer, checks} = input
  const fake = GitHub.layerTest({
    pulls: [
      {
        pull: {
          number: 7,
          title: 'Add sum',
          url: 'https://github.com/o/r/pull/7',
          author: 'ana',
          headSha: Sha.make('f'.repeat(40)),
          baseBranch: 'main',
        },
      },
    ],
    posted,
    ...(viewer === undefined ? {} : {viewer}),
  })
  return Layer.effect(
    GitHub,
    GitHub.useSync(github => ({
      ...github,
      pullRequest: request =>
        Effect.gen(function* () {
          const pull = yield* github.pullRequest(request)
          const head = yield* GitTest.shell({
            cwd: request.cwd,
            script: 'git ls-remote origin refs/pull/7/head | cut -f1',
          })
          return {...pull, headSha: Sha.make(head)}
        }),
      ...(checks === undefined
        ? {}
        : {waitForChecks: () => Effect.succeed(checks)}),
    }))
  ).pipe(Layer.provide(fake))
}

/**
 * The code-review Workflow's services on pull request 7, with a host that has
 * no model, GitHub faked, and a terminal the test scripts.
 */
export function layerWith(input: LayerInput) {
  const github = githubWith(input)
  return Layer.mergeAll(
    Workflow.layerMemory,
    Review.layerNoDeps.pipe(
      Layer.provideMerge(ReviewTarget.layerNoDeps),
      Layer.provideMerge(CommentSicko.layerNoDeps),
      Layer.provide([
        host(input),
        github,
        input.testing ?? MutationTesting.layerTest({}),
      ])
    ),
    DomainSpecificAgents.layer({
      agents: [CommentSicko.agent, ...Review.agents],
    }),
    BunServices.layer,
    TestTerminal.layer()
  ).pipe(Layer.provideMerge(Git.layer))
}

/**
 * A clone of an origin where pull request 7 adds `sum` to `a.ts` and adds
 * `b.tsx`, and whose `gate.commands` pass only on that head; the developer's
 * checkout stays on `main`.
 */
export const pulled = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["test -f b.tsx"]}}' > .github/agent-review.json`,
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

/** A push to pull request 7 after the clone, which moves its head on origin. */
export const pushed = Effect.fn('CodeReviewFixture.pushed')(function* (
  cwd: string
) {
  yield* GitTest.shell({
    cwd: `${cwd}/../origin`,
    script: [
      'git switch -q feature',
      'git commit -q --allow-empty -m more',
      'git update-ref refs/pull/7/head HEAD',
      'git switch -q main',
    ].join('\n'),
  })
})

export function decided(decision: Decision) {
  return {_tag: 'Decided', decision} as const
}

export const PROMPT = {_tag: 'Prompt'} as const
