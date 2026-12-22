import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Layer, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {project, run, stdout} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {lintDrift} from './lint-drift.ts'

const layer = Layer.mergeAll(Oxlint.layer, BunServices.layer)

function operator(argv: readonly string[]) {
  return run({command: lintDrift, argv})
}

function reviewed(installed: string, version: string) {
  return project({
    'bun.lock': `{"packages": {"oxlint": ["oxlint@${installed}", "", {}, "x"],},}`,
    'package.json': `{"reviewed-oxlint-version": "${version}"}`,
  })
}

describe('operator lint-drift', () => {
  test('in sync prints one line and succeeds', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        yield* operator(['--project', root, '--latest', '1.84.0'])
        const printed = yield* stdout()
        expect(printed).toBe(
          'oxlint is in sync: installed 1.83.0, reviewed 1.83.0, latest 1.84.0.\n'
        )
      }),
    }))

  test('--minor-threshold sets how many minors behind warns, and the run exits 5', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const error = yield* operator([
          '--project',
          root,
          '--latest',
          '1.86.0',
          '--minor-threshold',
          '3',
        ]).pipe(Effect.flip)
        expect(Runtime.getErrorExitCode(error)).toBe(5)
        const printed = yield* stdout()
        expect(printed).toContain('(threshold is 3)')
      }),
    }))

  test('--minor-threshold defaults to 5', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const error = yield* operator([
          '--project',
          root,
          '--latest',
          '1.88.0',
        ]).pipe(Effect.flip)
        expect(Runtime.getErrorExitCode(error)).toBe(5)
        const printed = yield* stdout()
        expect(printed).toContain('(threshold is 5)')
      }),
    }))

  test('an unreviewed bump exits 4', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.80.0')
        const error = yield* operator([
          '--project',
          root,
          '--latest',
          '1.83.0',
        ]).pipe(Effect.flip)
        expect(Runtime.getErrorExitCode(error)).toBe(4)
        const printed = yield* stdout()
        expect(printed).toStartWith('## oxlint rule drift detected\n')
      }),
    }))

  test.each([
    ['--minor-threshold', 'five', ['--latest', '1.83.0']],
    ['--minor-threshold', '0', ['--latest', '1.83.0']],
    ['--latest', 'next', []],
  ])(
    '%s %s is a usage error, and the report never prints',
    async (flag, value, rest) =>
      EffectTest.run({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* reviewed('1.83.0', '1.80.0')
          const exit = yield* operator([
            '--project',
            root,
            ...rest,
            flag,
            value,
          ]).pipe(Effect.exit)
          expect(Exit.isFailure(exit)).toBe(true)
          const printed = yield* stdout()
          expect(printed).not.toContain('## oxlint')
          const errors = yield* TestConsole.errorLines
          expect(errors.join('\n')).toContain(`Invalid value for flag ${flag}`)
        }),
      })
  )
})

/** Serves `fetch` as the npm registry until the test's Scope closes. */
const registry = Effect.fn('LintDriftTest.registry')(function* (
  fetch: () => Response
) {
  const server = yield* Effect.acquireRelease(
    Effect.sync(() => Bun.serve({port: 0, fetch})),
    served => Effect.promise(async () => served.stop(true))
  )
  return server.url.href
})

export interface RegistryRun {
  readonly root: string
  readonly registry: string
}

/** Runs `operator lint-drift` on `root` through the bin, against `registry`. */
const againstRegistry = Effect.fn('LintDriftTest.againstRegistry')(function* (
  input: RegistryRun
) {
  return yield* Subprocess.run({
    cmd: [
      process.execPath,
      `${PackageRoot.path}/src/cli.ts`,
      'lint-drift',
      '--project',
      input.root,
    ],
    env: {
      BUN_CONFIG_REGISTRY: input.registry,
      NPM_CONFIG_REGISTRY: input.registry,
    },
  })
})

const PACKUMENT = `{"name": "oxlint", "dist-tags": {"latest": "1.95.0"}, "versions": {"1.95.0": {"name": "oxlint", "version": "1.95.0"}}}`

describe('operator lint-drift with no --latest', () => {
  test('asks the configured registry for the latest oxlint', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const url = yield* registry(
          () =>
            new Response(PACKUMENT, {
              headers: {'content-type': 'application/json'},
            })
        )
        const root = yield* reviewed('1.83.0', '1.83.0')
        const result = yield* againstRegistry({root, registry: url})
        expect(result.exitCode).toBe(5)
        expect(result.stdout).toContain('latest published `1.95.0`')
      }),
    }))

  test('a registry that cannot answer exits 2 and says why on stderr, since drift is unknown', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const url = yield* registry(() => new Response('down', {status: 503}))
        const root = yield* reviewed('1.83.0', '1.80.0')
        const result = yield* againstRegistry({root, registry: url})
        expect(result.exitCode).toBe(2)
        expect(result.stdout).toBe('')
        expect(result.stderr).toContain('bun info oxlint version failed:')
      }),
    }))
})
