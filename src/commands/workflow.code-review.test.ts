import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger, Option} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {Adr} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

const BLOCKER = {
  file: 'a.ts',
  line: 2,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts',
  problem: 'It returns a - b.',
}

const host = AgentHost.layerTest({
  'correctness-reviewer': {report: {findings: [BLOCKER]}},
  'frontend-quality-reviewer': {report: {findings: []}},
  'architecture-reviewer': {report: {findings: []}},
  'performance-reviewer': {report: {findings: []}},
  'accessibility-reviewer': {report: {findings: []}},
})

/** The Command's services on the given Step Records, with canned Reviewers. */
function layerOn(records: typeof Workflow.layerMemory) {
  return Layer.mergeAll(
    Layer.mock(Adr, {}),
    records,
    Review.layerNoDeps.pipe(
      Layer.provideMerge(ReviewTarget.layer),
      Layer.provideMerge(CommentSicko.layerNoDeps),
      Layer.provide([
        host,
        Layer.mock(GitHub, {}),
        MutationTesting.layerTest({}),
      ])
    ),
    DomainSpecificAgents.layer({agents: Review.agents}),
    host,
    Oxlint.layer,
    BunServices.layer
  ).pipe(Layer.provideMerge(Git.layer))
}

const layer = layerOn(Workflow.layerMemory)

/** A clone whose base sets `settings`, on a branch that edits `a.ts`. */
const changed = Effect.fn('CodeReviewCommandTest.changed')(function* (
  settings: string
) {
  const cwd = yield* GitTest.clone([
    'mkdir -p .github',
    `printf '%s' '${settings}' > .github/agent-review.json`,
    "printf 'export const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* GitTest.shell({
    cwd,
    script: [
      'git switch -q -c feature',
      "printf 'export const a = 1\\nexport const sum = (x, y) => x - y\\n' > a.ts",
    ].join('\n'),
  })
  return cwd
})

const GATED = '{"gate": {"commands": ["true"]}}'

const SUMMARY =
  'code-review found 1 blocker and 0 nice to haves from 5 of 5 Reviewers, so the draft requests changes.'

interface OperatorInput {
  readonly cwd: string
  readonly argv: readonly string[]
}

/** `operator workflow <argv>` run in `cwd`. */
const operator = Effect.fn('CodeReviewCommandTest.operator')(function* (
  input: OperatorInput
) {
  const {cwd, argv} = input
  yield* Command.runWith(
    workflow({
      commentCleanup: CommentCleanup,
      codeReview: CodeReview,
      ruleChanges: workflowRuleChanges(RuleChanges),
      adrReview: adrReview(AdrReview),
    }),
    {version: 'test'}
  )([...argv, '--model-source', 'api-key']).pipe(
    Effect.provideService(Workflow.Directory, cwd),
    Effect.provideService(Logger.LogToStderr, true)
  )
})

/** The error `operator workflow <argv>` fails with, as text. */
const failure = Effect.fn('CodeReviewCommandTest.failure')(function* (
  input: OperatorInput
) {
  const error = yield* operator(input).pipe(Effect.flip)
  return 'errors' in error
    ? error.errors.map(({message}) => message).join('\n')
    : error._tag
})

describe('operator workflow code-review', () => {
  test("reviews the working tree against origin's default branch, and prints the verdict, the draft and the run folder", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        yield* operator({cwd, argv: ['code-review', '--run-id', 'r1']})
        const lines = yield* TestConsole.logLines
        const draft = yield* Files.readText(
          `${cwd}/.operator/runs/r1/review.md`
        )
        expect(lines).toEqual([
          SUMMARY,
          `Draft: ${cwd}/.operator/runs/r1/review.md`,
          `Run folder: ${cwd}/.operator/runs/r1`,
        ])
        expect(Option.getOrElse(draft, () => '')).toContain('Sum subtracts')
      }),
    }))

  test('reviews against the branch --base names', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        yield* operator({
          cwd,
          argv: ['code-review', '--base', 'main', '--run-id', 'r2'],
        })
        const input = yield* Files.readText(
          `${cwd}/.operator/runs/r2/input.json`
        )
        expect(Option.getOrElse(input, () => '')).toContain('"base": "main"')
      }),
    }))

  test('fails before any Reviewer when the base sets no gate commands', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* changed('{}')
        const error = yield* operator({
          cwd,
          argv: ['code-review', '--run-id', 'r3'],
        }).pipe(Effect.flip)
        const lines = yield* TestConsole.logLines
        expect(error._tag).toBe('UserError')
        expect(lines[0]).toBe(
          'code-review stopped before any Reviewer, since .github/agent-review.json at the base sets no gate.commands.'
        )
      }),
    }))

  test('fails on --base together with --input', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        const message = yield* failure({
          cwd,
          argv: [
            'code-review',
            '--base',
            'main',
            '--input',
            '{"target": {"_tag": "WorkingTree"}}',
          ],
        })
        expect(message).toContain('--input')
        expect(message).toContain('--base')
      }),
    }))
})

describe('bun src/cli.ts workflow code-review', () => {
  test('replays a run from its Step Records and leaves the checkout alone', async () =>
    EffectTest.run({
      layer: layerOn(Workflow.layer),
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        const status = 'git status --porcelain; git worktree list | wc -l'
        const before = yield* GitTest.shell({cwd, script: status})
        yield* operator({cwd, argv: ['code-review']})
        const replayed = yield* Subprocess.run({
          cmd: [
            'bun',
            `${PackageRoot.path}/src/cli.ts`,
            'workflow',
            'code-review',
            '--model-source',
            'api-key',
            '--records',
            'strict',
          ],
          cwd,
        })
        const after = yield* GitTest.shell({cwd, script: status})
        expect(replayed.exitCode).toBe(0)
        expect(replayed.stdout.split('\n')[0]).toBe(SUMMARY)
        expect(replayed.stderr).toContain(
          'code-review/review-correctness replayed'
        )
        expect(replayed.stderr).toContain('code-review/conclude replayed')
        expect(after).toBe(before)
      }),
    }))
})
