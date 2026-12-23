import type {RunInput} from '../agent-host/main.ts'
import type {ReportSchema} from '../domain-specific-agents/main.ts'
import type {Report} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

interface Call {
  readonly input: RunInput<ReportSchema>
  readonly skills: readonly string[]
  readonly headCommit: string
}

const REPORT: Report = {
  findings: [
    {
      file: 'a.ts',
      line: 2,
      tier: 'blocker',
      category: 'logic-bug',
      title: 'Wrong sum',
      problem: 'It subtracts.',
    },
  ],
}

interface HostInput {
  readonly calls: Call[]
  readonly during?: (input: RunInput<ReportSchema>) => Effect.Effect<void>
}

/** A host that records each call and the skills folders it was given. */
function host(input: HostInput) {
  const {calls, during = () => Effect.void} = input
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        const skills = yield* AgentHost.Skills
        const headCommit = yield* GitTest.shell({
          cwd: run.cwd ?? '',
          script: 'git rev-parse HEAD',
        })
        calls.push({input: run, skills, headCommit})
        yield* during(run)
        return REPORT
      }),
  })
}

function layerWith(input: HostInput) {
  return Review.layerNoDeps.pipe(
    Layer.provideMerge(ReviewTarget.layer),
    Layer.provide([
      host(input),
      Layer.mock(GitHub, {}),
      MutationTesting.layerTest({}),
      Layer.mock(CommentSicko, {}),
    ]),
    Layer.provideMerge(Git.layer)
  )
}

/**
 * A clone whose working tree edits the code and every kind of guidance its
 * base holds.
 */
const changed = GitTest.clone([
  'mkdir -p .agents/skills/house-rules docs/adr',
  "printf -- '---\\nname: house-rules\\ndescription: Base house rules.\\n---\\n' > .agents/skills/house-rules/SKILL.md",
  "printf 'BASE DOC\\n' > docs/errors.md",
  "printf 'BASE ADR\\n' > docs/adr/0001-sums.md",
  "printf 'BASE AGENTS\\n' > AGENTS.md",
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
])

const SETTINGS = {
  'project-context': 'A calculator.',
  'review-correctness': {skills: ['house-rules'], docs: ['docs/errors.md']},
  adrs: {
    'docs/adr/0001-sums.md': {
      paths: ['*.ts'],
      reviewers: ['review-correctness' as const],
    },
  },
}

const reviewChange = Effect.fn('ReviewReviewerTest.reviewChange')(function* () {
  const cwd = yield* changed
  yield* GitTest.shell({
    cwd,
    script: [
      'git switch -q -c feature',
      "printf 'export const a = 1\\nexport const sum = (x, y) => x - y\\n' > a.ts",
      "printf -- '---\\nname: house-rules\\ndescription: Head house rules.\\n---\\n' > .agents/skills/house-rules/SKILL.md",
      "printf 'HEAD DOC\\n' > docs/errors.md",
      "printf 'HEAD AGENTS\\n' > AGENTS.md",
    ].join('\n'),
  })
  const targets = yield* ReviewTarget
  const review = yield* Review
  const snapshot = yield* targets.snapshot({
    cwd,
    target: {_tag: 'WorkingTree'},
  })
  const worktrees = yield* targets.worktrees({cwd, snapshot})
  const files = snapshot._tag === 'WorkingTree' ? snapshot.files : []
  const plan = yield* review.plan({files, settings: SETTINGS})
  const [reviewer] = plan.reviewers
  if (reviewer === undefined) return yield* Effect.die('no Reviewer planned')
  const report = yield* review.review({
    reviewer,
    files: plan.files,
    snapshot,
    worktrees,
  })
  return {report, worktrees}
})

describe('Review.review, the Reviewer Step', () => {
  test("runs the Reviewer's agent on its own worktree of the head and returns its report", async () => {
    const calls: Call[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const {report, worktrees} = yield* reviewChange()
        expect(report).toEqual(REPORT)
        expect(calls).toHaveLength(1)
        expect(calls[0]?.input).toMatchObject({
          agent: 'correctness-reviewer',
          reads: [worktrees.base.path],
          timeout: '15 minutes',
        })
        expect(calls[0]?.input.cwd).not.toBe(worktrees.head.path)
        expect(calls[0]?.headCommit).toBe(worktrees.head.commit)
      }),
    })
  })

  test('loads skills only from the base worktree, so the change cannot edit its own guidance', async () => {
    const calls: Call[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const {worktrees} = yield* reviewChange()
        expect(calls[0]?.skills).toEqual([
          `${worktrees.base.path}/.agents/skills`,
        ])
      }),
    })
  })

  test('the first message points at the lines, docs and ADRs in the base worktree, never at their text', async () => {
    const calls: Call[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const {worktrees} = yield* reviewChange()
        const base = worktrees.base.path
        const prompt = calls[0]?.input.prompt ?? ''
        expect(prompt).toContain('`a.ts`: lines 2')
        expect(prompt).toContain('`house-rules`')
        expect(prompt).toContain(`${base}/docs/errors.md`)
        expect(prompt).toContain(`${base}/AGENTS.md`)
        expect(prompt).toContain(`${base}/docs/adr/0001-sums.md`)
        expect(prompt).toContain('A calculator.')
        expect(prompt).not.toMatch(/BASE|HEAD/u)
      }),
    })
  })

  test('fails with the tree check when the session changed a tracked file of the head worktree', async () => {
    const calls: Call[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls,
        during: run =>
          Files.writeText({path: `${run.cwd}/a.ts`, text: 'tampered\n'}),
      }),
      effect: Effect.gen(function* () {
        const error = yield* reviewChange().pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'ReviewTarget.TreeChanged',
          files: ['a.ts'],
        })
      }),
    })
  })
})
