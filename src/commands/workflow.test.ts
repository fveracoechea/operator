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

/** A repo with a commented `a.ts` and a plain `b.ts`. */
const REPO = [
  "printf '// one\\n// two\\nconst a = 1\\n' > a.ts",
  "printf 'const b = 1\\n' > b.ts",
  'git add -A',
  'git commit -q -m init',
]

const host = AgentHost.layerTest({
  'comment-sicko': {
    report: {deletions: [{path: 'a.ts', text: '// one'}], keeps: [], flags: []},
  },
}).pipe(Layer.merge(MutationTesting.layerTest({})))

/**
 * The Command's services on the given Step Records, with Comment Sicko
 * answering from a canned report.
 */
function layerOn(records: typeof Workflow.layerMemory) {
  return Layer.mergeAll(
    Layer.mock(Adr, {}),
    records,
    CommentSicko.layerNoDeps.pipe(Layer.provide(host)),
    Layer.mock(Review, {}),
    DomainSpecificAgents.layer({agents: [CommentSicko.agent]}),
    ReviewTarget.layer,
    host,
    Oxlint.layer,
    BunServices.layer
  ).pipe(Layer.provideMerge(Git.layer))
}

const layer = layerOn(Workflow.layerMemory)

const SUMMARY =
  'comment-cleanup deleted 1 comment (2 -> 1 comment lines in 1 file), skipped 0 and flagged 0 symbols; applied to 1 file.'

const RETURNED =
  'comment-cleanup deleted 1 comment (2 -> 1 comment lines in 1 file), skipped 0 and flagged 0 symbols; the patch is in patch.diff.'

const WORKING_TREE =
  'comment-cleanup deleted 0 comments (1 -> 1 comment lines in 1 file), skipped 1 and flagged 0 symbols; applied to 0 files.'

const INPUT =
  '{"target": {"_tag": "Paths", "paths": ["a.ts"]}, "deliver": "return"}'

interface OperatorInput {
  readonly cwd: string
  readonly argv: readonly string[]
}

/** `operator workflow <argv>` run in `cwd`. */
const operator = Effect.fn('WorkflowCommandTest.operator')(function* (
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
  )(argv).pipe(
    Effect.provideService(Workflow.Directory, cwd),
    Effect.provideService(Logger.LogToStderr, true)
  )
})

/** The error `operator workflow <argv>` fails with, as text. */
const failure = Effect.fn('WorkflowCommandTest.failure')(function* (
  input: OperatorInput
) {
  const error = yield* operator(input).pipe(Effect.flip)
  return 'errors' in error
    ? error.errors.map(({message}) => message).join('\n')
    : error._tag
})

describe('operator workflow comment-cleanup', () => {
  test('runs on --paths and prints a short summary with the run folder', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        yield* operator({
          cwd,
          argv: [
            'comment-cleanup',
            '--paths',
            'a.ts',
            'b.ts',
            '--run-id',
            'r1',
          ],
        })
        const lines = yield* TestConsole.logLines
        const result = yield* Files.readText(
          `${cwd}/.operator/runs/r1/result.json`
        )
        expect(lines).toEqual([SUMMARY, `Run folder: ${cwd}/.operator/runs/r1`])
        expect(Option.isSome(result)).toBe(true)
      }),
    }))

  test('takes the whole input as JSON with --input', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        yield* operator({cwd, argv: ['comment-cleanup', '--input', INPUT]})
        const lines = yield* TestConsole.logLines
        expect(lines[0]).toBe(RETURNED)
      }),
    }))

  test('--deliver return leaves the working tree alone', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        yield* operator({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--deliver', 'return'],
        })
        const lines = yield* TestConsole.logLines
        const status = yield* GitTest.shell({cwd, script: 'git status --short'})
        expect(lines[0]).toBe(RETURNED)
        expect(status).toBe('')
      }),
    }))

  test('fails on --input together with a Workflow flag', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const message = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--input', INPUT, '--paths', 'a.ts'],
        })
        const withDeliver = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--input', INPUT, '--deliver', 'apply'],
        })
        expect(message).toContain('--input')
        expect(message).toContain('--paths')
        expect(withDeliver).toContain('--deliver')
      }),
    }))

  test('fails on --continue together with any input', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const withPaths = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--continue', 'r1', '--paths', 'a.ts'],
        })
        const withInput = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--continue', 'r1', '--input', INPUT],
        })
        expect(withPaths).toContain('--continue')
        expect(withInput).toContain('--continue')
      }),
    }))

  test('runs on the working tree against --base', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        yield* GitTest.shell({
          cwd,
          script: "git switch -q -c feature; printf '// new\\n' > c.ts",
        })
        yield* operator({cwd, argv: ['comment-cleanup', '--base', 'main']})
        const lines = yield* TestConsole.logLines
        expect(lines[0]).toBe(WORKING_TREE)
      }),
    }))

  test('fails with no flags in a repo whose origin has no default branch', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const error = yield* operator({cwd, argv: ['comment-cleanup']}).pipe(
          Effect.flip
        )
        expect(error).toMatchObject({_tag: 'ReviewTarget.NoDefaultBase'})
      }),
    }))

  test('fails on --base together with --paths or --input', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const withPaths = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--base', 'main', '--paths', 'a.ts'],
        })
        const withInput = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--base', 'main', '--input', INPUT],
        })
        expect(withPaths).toContain('--base')
        expect(withPaths).toContain('--paths')
        expect(withInput).toContain('--input')
        expect(withInput).toContain('--base')
      }),
    }))

  test('fails on a --run-id that already exists, and continues it with --continue', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const argv = [
          'comment-cleanup',
          '--paths',
          'a.ts',
          '--deliver',
          'return',
          '--run-id',
          'r1',
        ]
        yield* operator({cwd, argv})
        const again = yield* failure({cwd, argv})
        yield* operator({
          cwd,
          argv: ['comment-cleanup', '--continue', 'r1', '--records', 'strict'],
        })
        const lines = yield* TestConsole.logLines
        expect(again).toBe('Workflow.RunExists')
        expect(lines.at(-1)).toBe(`Run folder: ${cwd}/.operator/runs/r1`)
      }),
    }))

  test('passes --records, --steps and --shard to the runner', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const strict = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--records', 'strict'],
        })
        const stepped = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--steps', 'snapshot'],
        })
        const sharded = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--shard', '3/2'],
        })
        expect(strict).toBe('Workflow.StepRecordMissing')
        expect(stepped).toBe('Workflow.StepRecordMissing')
        expect(sharded).toContain('--shard')
      }),
    }))
})

describe('operator workflow --profile', () => {
  test('keys the Judge Step by Profile, local by default', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        const strict = ['--records', 'strict']
        yield* operator({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--deliver', 'return'],
        })
        yield* operator({
          cwd,
          argv: [
            'comment-cleanup',
            '--paths',
            'a.ts',
            '--profile',
            'local',
            '--deliver',
            'return',
            ...strict,
          ],
        })
        const underCi = yield* failure({
          cwd,
          argv: [
            'comment-cleanup',
            '--paths',
            'a.ts',
            '--profile',
            'ci',
            ...strict,
          ],
        })
        const unknown = yield* failure({
          cwd,
          argv: ['comment-cleanup', '--paths', 'a.ts', '--profile', 'dev'],
        })
        expect(underCi).toBe('Workflow.StepRecordMissing')
        expect(unknown).toContain('--profile')
      }),
    }))
})

describe('bun src/cli.ts workflow comment-cleanup', () => {
  test('replays Judge from its Step Record, runs Apply, Verify and Deliver, and prints the summary on stdout and its logs on stderr', async () =>
    EffectTest.run({
      layer: layerOn(Workflow.layer),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(REPO)
        yield* operator({
          cwd,
          argv: [
            'comment-cleanup',
            '--paths',
            'a.ts',
            'b.ts',
            '--deliver',
            'return',
          ],
        })
        const replayed = yield* Subprocess.run({
          cmd: [
            'bun',
            `${PackageRoot.path}/src/cli.ts`,
            'workflow',
            'comment-cleanup',
            '--paths',
            'a.ts',
            'b.ts',
            '--steps',
            'apply,verify,deliver',
            '--records',
            'fresh',
          ],
          cwd,
        })
        const [summary, folder] = replayed.stdout.trim().split('\n')
        expect(replayed.exitCode).toBe(0)
        expect(summary).toBe(SUMMARY)
        expect(folder).toMatch(/^Run folder: .*\/\.operator\/runs\/\S+$/u)
        const diff = yield* GitTest.shell({cwd, script: 'git diff -U0'})
        expect(replayed.stderr).toContain('comment-cleanup/count replayed')
        expect(replayed.stderr).toContain('comment-cleanup/judge replayed')
        expect(replayed.stderr).toContain('comment-cleanup/apply ran')
        expect(replayed.stderr).toContain('comment-cleanup/verify ran')
        expect(replayed.stderr).toContain('comment-cleanup/deliver ran')
        expect(
          diff.split('\n').filter(line => /^[-+](?![-+])/u.test(line))
        ).toEqual(['-// one'])
      }),
    }))

  test("replays a working tree run against origin's default branch with no target flags", async () =>
    EffectTest.run({
      layer: layerOn(Workflow.layer),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone([
          "printf '// one\\nconst a = 1\\n' > a.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const status = 'git status --porcelain; git worktree list | wc -l'
        yield* GitTest.shell({
          cwd,
          script: "git switch -q -c feature; printf '// new\\n' > c.ts",
        })
        const before = yield* GitTest.shell({cwd, script: status})
        yield* operator({cwd, argv: ['comment-cleanup', '--deliver', 'return']})
        const result = yield* Subprocess.run({
          cmd: [
            'bun',
            `${PackageRoot.path}/src/cli.ts`,
            'workflow',
            'comment-cleanup',
            '--steps',
            'deliver',
          ],
          cwd,
        })
        const after = yield* GitTest.shell({cwd, script: status})
        expect(result.stderr).not.toContain('Error')
        expect(result.stdout.split('\n')[0]).toBe(WORKING_TREE)
        expect(result.stderr).toContain('comment-cleanup/judge replayed')
        expect(after).toBe(before)
      }),
    }))
})
