import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'

import {describe, expect, test} from 'bun:test'
import {Duration, Effect, Fiber, Option} from 'effect'
import {TestClock} from 'effect/testing'

import {layerWith} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {Review} from '../modules/review/main.ts'
import {RunId, Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

/** A clone whose gate passes only once the ignored `installed` file exists. */
const cloned = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["test -f installed"]}}' > .github/agent-review.json`,
  "printf 'installed\\n' > .gitignore",
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
])

const review = Effect.fn('CodeReviewGateTest.review')(function* (cwd: string) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: CodeReview, input: {target: {_tag: 'WorkingTree'}}})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd)
    )
})

const failingProject = Effect.fn('CodeReviewGateTest.failingProject')(
  function* (script: string) {
    const cwd = yield* GitTest.clone([
      'mkdir -p .github',
      `printf '%s' '{"gate":{"commands":["bash check.sh","touch gate-continued"]}}' > .github/agent-review.json`,
      `cat > check.sh <<'CHECK'\n${script}\nCHECK`,
      "printf 'export const a = 1\\n' > a.ts",
      'git add -A',
      'git commit -q -m init',
    ])
    yield* GitTest.shell({
      cwd,
      script: "printf 'export const a = 2\\n' > a.ts",
    })
    return cwd
  }
)

describe('CodeReview, a gate command that fails', () => {
  test('summarizes a short failure with the trusted source and reproduction directory', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* failingProject(
          "printf 'short test diagnostic\\n' >&2\nexit 2"
        )
        const run = yield* review(cwd)
        if (run.result._tag !== 'Stopped')
          throw new Error('the review did not stop')
        expect(run.result.reason).toMatchObject({
          _tag: 'GateFailed',
          exitCode: 2,
        })
        const summary = Review.stopSummary({
          name: CodeReview.name,
          reason: run.result.reason,
        })
        expect(summary).toContain('stopped before any Reviewer')
        expect(summary).toContain('`bash check.sh` exited with 2')
        expect(summary).toContain(
          '`gate.commands` in `.github/agent-review.json` at the merge-base'
        )
        expect(summary).toContain(cwd)
        expect(summary).toContain('project’s intended environment')
        expect(summary).toContain(`${run.folder}/gate-failure.log`)
        expect(summary).not.toContain('short test diagnostic')
        expect(calls).toEqual([])
      }),
    })
  })

  test('keeps the original stderr diagnostic and final failure summary', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* failingProject(
          [
            "printf 'initial stderr diagnostic: actual=wrong' >&2",
            "printf '%80000s' '' >&2",
            "printf 'final stderr failure summary\\n' >&2",
            'exit 7',
          ].join('\n')
        )
        const run = yield* review(cwd)
        const result = yield* Effect.promise(async () =>
          Bun.file(`${run.folder}/result.json`).text()
        )
        expect(run.result).toMatchObject({
          _tag: 'Stopped',
          reason: {
            _tag: 'GateFailed',
            command: 'bash check.sh',
            exitCode: 7,
            truncated: true,
          },
        })
        if (run.result._tag !== 'Stopped')
          throw new Error('the review did not stop')
        expect(
          Review.stopSummary({name: CodeReview.name, reason: run.result.reason})
        ).toContain('diagnostics were truncated')
        expect(result).not.toContain('final stderr failure summary')
        expect(result).not.toContain('initial stderr diagnostic')
        expect(result).toContain('truncated')
        const path = `${run.folder}/gate-failure.log`
        expect(result).toContain(path)
        const log = yield* Effect.promise(async () => Bun.file(path).text())
        expect(log).toContain('initial stderr diagnostic: actual=wrong')
        expect(log).toContain('final stderr failure summary')
        expect(log).toContain('truncated')
        expect(log.length).toBeLessThan(70_000)
        expect(result.length).toBeLessThan(8_000)
        expect(calls).toEqual([])
        const continued = yield* Effect.promise(async () =>
          Bun.file(`${cwd}/gate-continued`).exists()
        )
        expect(continued).toBe(false)
      }),
    })
  })

  test('keeps sanitized subprocess output only in the private artifact', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const inherited = 'synthetic-inherited-510-credential'
    const assignment = 'synthetic-child-only-510-credential'
    const token = `ghp_${'A'.repeat(36)}`
    const runId = RunId.make('diagnostics')
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const previous = Bun.env.OPERATOR_TEST_GATE_TOKEN
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            Bun.env.OPERATOR_TEST_GATE_TOKEN = `${inherited}\nxq-77\npz-28`
          }),
          () =>
            Effect.sync(() => {
              if (previous === undefined)
                delete Bun.env.OPERATOR_TEST_GATE_TOKEN
              else Bun.env.OPERATOR_TEST_GATE_TOKEN = previous
            })
        )
        const cwd = yield* failingProject(
          [
            "printf 'leave this file alone\\n' > protected.txt",
            'ln -s "$PWD/protected.txt" .operator/runs/diagnostics/gate-failure.log',
            'printf \'initial stdout diagnostic: %s\\n\' "$OPERATOR_TEST_GATE_TOKEN"',
            "printf 'credential fragment at start: xq-77\\n'",
            `printf 'initial stderr diagnostic: DATABASE_URL=%s\\n' '${assignment}' >&2`,
            "printf '%200000s\\n' ''",
            "printf 'progress %s\\n' {1..5000} >&2",
            "printf 'a credential fragment: pz-28\\n' >&2",
            `printf 'final stdout summary: %s\\n' '${token}'`,
            `printf 'final stderr summary\\n' >&2`,
            'exit 5',
          ].join('\n')
        )
        const {folder} = yield* review(cwd).pipe(
          Effect.provideService(Workflow.RunId, Option.some(runId))
        )
        const protectedFile = yield* Effect.promise(async () =>
          Bun.file(`${cwd}/protected.txt`).text()
        )
        expect(protectedFile).toBe('leave this file alone\n')
        const log = Bun.file(`${folder}/gate-failure.log`)
        const {mode} = yield* Effect.promise(async () => log.stat())
        expect(mode % 0o1000).toBe(0o600)
        const artifact = yield* Effect.promise(async () => log.text())
        const result = yield* Effect.promise(async () =>
          Bun.file(`${folder}/result.json`).text()
        )
        expect(artifact).toContain('initial stdout diagnostic: [redacted]')
        expect(artifact).toContain(
          'initial stderr diagnostic: DATABASE_URL=[redacted]'
        )
        expect(artifact).toContain('final stderr summary')
        expect(artifact).toContain('final stdout summary: [redacted]')
        expect(artifact).toContain('a credential fragment: [redacted]')
        expect(artifact).toContain('credential fragment at start: [redacted]')
        expect(result).not.toContain('initial stdout diagnostic')
        expect(result).not.toContain('final stderr summary')
        for (const evidence of [artifact, result]) {
          expect(evidence).not.toContain(inherited)
          expect(evidence).not.toContain(assignment)
          expect(evidence).not.toContain(token)
          expect(evidence).not.toContain('xq-77')
          expect(evidence).not.toContain('pz-28')
        }
        expect(artifact).toContain('--- stdout ---')
        expect(artifact).toContain('--- stderr ---')
        expect(artifact.length).toBeLessThan(70_000)
        expect(calls).toEqual([])
      }),
    })
  })

  test.each([
    ['short', 'CONFIG_OVERRIDE'],
    ['long', 'CONFIG_OVERRIDE'],
    ['long', 'project.config'],
    ['short', 'project-config'],
  ] as const)(
    'omits a %s environment dump of %s with unlabeled continuation lines',
    async (length, name) => {
      await EffectTest.runLive({
        layer: layerWith({calls: [], posted: []}),
        effect: Effect.gen(function* () {
          const prefix = length === 'long' ? "printf '%80000s\\n' ''" : ':'
          const value =
            length === 'long'
              ? `"$(printf 'first-fixture-value\\n%80000s\\nunlabeled-fixture-continuation' '')"`
              : "$'first-fixture-value\\nunlabeled-fixture-continuation'"
          const cwd = yield* failingProject(
            [
              prefix,
              `env -i ${name}=${value} env`,
              "printf 'safe stderr diagnosis\\n' >&2",
              'exit 7',
            ].join('\n')
          )
          const run = yield* review(cwd)
          const artifact = yield* Files.readText(
            `${run.folder}/gate-failure.log`
          )
          const log = Option.getOrThrow(artifact)
          expect(log).not.toContain('first-fixture-value')
          expect(log).not.toContain('unlabeled-fixture-continuation')
          expect(log).toContain('possible environment dump')
          expect(log).toContain('safe stderr diagnosis')
        }),
      })
    }
  )

  test('omits a long stream starting with an ambiguous standalone assignment', async () =>
    EffectTest.runLive({
      layer: layerWith({calls: [], posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* failingProject(
          "printf 'actual=wrong%80000sambiguous tail\\n' ''\nexit 7"
        )
        const run = yield* review(cwd)
        const artifact = yield* Files.readText(`${run.folder}/gate-failure.log`)
        const log = Option.getOrThrow(artifact)
        expect(log).toContain('possible environment dump')
        expect(log).not.toContain('actual=wrong')
        expect(log).not.toContain('ambiguous tail')
      }),
    }))

  test('records a timed-out command as exit 124', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.run({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* failingProject('touch gate-ready\nexec sleep 30')
        const pending = yield* review(cwd).pipe(
          Effect.provideService(Review.GateTimeout, Duration.seconds(1)),
          Effect.forkScoped
        )
        const ready = yield* Effect.promise(async () => {
          await Bun.sleep(10)
          return Bun.file(`${cwd}/gate-ready`).exists()
        }).pipe(Effect.repeat({until: found => found, times: 500}))
        expect(ready).toBe(true)
        yield* TestClock.adjust('3 seconds')
        const run = yield* Fiber.join(pending)
        if (run.result._tag !== 'Stopped')
          throw new Error('the review did not stop')
        expect(run.result.reason).toMatchObject({
          _tag: 'GateFailed',
          exitCode: 124,
          command: 'bash check.sh',
        })
        expect(
          Review.stopSummary({name: CodeReview.name, reason: run.result.reason})
        ).toContain('so operator stopped it')
        const artifact = yield* Effect.promise(async () =>
          Bun.file(`${run.folder}/gate-failure.log`).text()
        )
        expect(artifact).toContain('so operator stopped it')
        expect(calls).toEqual([])
      }),
    })
  })

  test('keeps the gate failure when the diagnostics file cannot be replaced', async () => {
    await EffectTest.runLive({
      layer: layerWith({calls: [], posted: []}),
      effect: Effect.gen(function* () {
        const runId = RunId.make('diagnostics')
        const cwd = yield* failingProject(
          "mkdir .operator/runs/diagnostics/gate-failure.log\nprintf 'local only\\n'\nexit 42"
        )
        const run = yield* review(cwd).pipe(
          Effect.provideService(Workflow.RunId, Option.some(runId))
        )
        if (
          run.result._tag !== 'Stopped' ||
          run.result.reason._tag !== 'GateFailed'
        )
          throw new Error('the review did not stop at the gate')
        expect(run.result.reason.exitCode).toBe(42)
        expect(run.result.reason.diagnostics).toBeUndefined()
        expect(
          Review.stopSummary({name: CodeReview.name, reason: run.result.reason})
        ).toContain('private diagnostics artifact could not be saved')
        const entries = yield* Files.entries(run.folder)
        expect(entries.some(({name}) => name.endsWith('.tmp'))).toBe(false)
        const result = yield* Effect.promise(async () =>
          Bun.file(`${run.folder}/result.json`).text()
        )
        expect(result).not.toContain('local only')
      }),
    })
  })

  test('retains the launcher exit code and stops its worker when that worker keeps the pipes open', async () => {
    await EffectTest.runLive({
      layer: layerWith({calls: [], posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* failingProject(
          [
            'bash -c \'trap "touch worker-stopped; exit" TERM; touch worker-ready; sleep 30\' &',
            'until test -f worker-ready; do sleep .01; done',
            "printf 'launcher failed\\n' >&2",
            'exit 17',
          ].join('\n')
        )
        const run = yield* review(cwd).pipe(
          Effect.provideService(Review.GateTimeout, Duration.seconds(20)),
          Effect.timeout('10 seconds')
        )
        expect(run.result).toMatchObject({
          _tag: 'Stopped',
          reason: {_tag: 'GateFailed', exitCode: 17},
        })
        const workerStopped = yield* Files.exists(`${cwd}/worker-stopped`)
        expect(workerStopped).toBe(true)
        const artifact = yield* Files.readText(`${run.folder}/gate-failure.log`)
        expect(Option.getOrUndefined(artifact)).toContain('launcher failed')
      }),
    })
  })

  test('writes no Step Record, so a rerun on the same tree runs the gate again', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        yield* GitTest.shell({
          cwd,
          script: "printf 'export const a = 2\\n' > a.ts",
        })
        const first = yield* review(cwd)
        yield* GitTest.shell({cwd, script: 'touch installed'})
        const second = yield* review(cwd)
        expect(first.result).toMatchObject({
          _tag: 'Stopped',
          reason: {_tag: 'GateFailed', command: 'test -f installed'},
        })
        expect(second.result._tag).toBe('AwaitingApproval')
      }),
    })
  })
})

describe('CodeReview, a working tree with no change', () => {
  test('stops before the gate and any model call', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        const run = yield* review(cwd)
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {_tag: 'NoChanges', base: 'origin/main'},
        })
        expect(calls).toEqual([])
      }),
    })
  })
})
