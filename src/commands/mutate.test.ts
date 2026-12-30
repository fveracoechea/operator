import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Layer, Option, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {run, stdout} from '../fixtures/check-command.ts'
import {
  ADULT,
  adultTest,
  BOTH_EDGES,
  consumer,
  MEMBERS,
  onFeature,
  project,
  shell,
  STRYKER,
  VERIFIED,
  WEAK_TEST,
} from '../fixtures/mutation-testing.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {mutate} from './mutate.ts'

const layer = Layer.mergeAll(MutationTesting.layer, BunServices.layer)

function operator(argv: readonly string[]) {
  return run({command: mutate, argv})
}

/** The exit code of a run, 0 when it succeeds. */
const exitCode = Effect.fn('MutateCommandTest.exitCode')(function* (
  argv: readonly string[]
) {
  return yield* Effect.match(operator(argv), {
    onFailure: error => Runtime.getErrorExitCode(error),
    onSuccess: () => 0,
  })
})

describe('operator mutate, usage errors exit 1 and mutate nothing', () => {
  test.each([
    ['no file and no --since', []],
    ['--base without --since', ['src/adult.ts', '--base', 'main']],
    ['--changed-only without --since', ['src/adult.ts', '--changed-only']],
    ['a shard past the shard count', ['src/adult.ts', '--shard', '3/2']],
    ['a shard counted from 0', ['src/adult.ts', '--shard', '0/2']],
    ['a shard that is not i/n', ['src/adult.ts', '--shard', '1']],
    ['a shard that is not numbers', ['src/adult.ts', '--shard', 'a/b']],
    ['no cores', ['src/adult.ts', '--cores', '0']],
    ['a time limit of no minutes', ['src/adult.ts', '--time-limit', '0']],
  ])('%s', async (_, argv) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const code = yield* exitCode(['--project', root, ...argv])
        const text = yield* stdout()
        expect(code).toBe(1)
        expect(text).not.toContain('mutate: ')
        expect(text).not.toContain(': untested: ')
      }),
    })
  )
})

describe('operator mutate, exit codes', () => {
  test('an untested unit prints its line and exits 2', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const code = yield* exitCode([
          '--project',
          root,
          `${root}/src/adult.ts`,
        ])
        const text = yield* stdout()
        const errors = yield* TestConsole.errorLines
        expect(code).toBe(2)
        expect(text).toStartWith('src/adult.ts: untested: ')
        expect(errors).toEqual([])
      }),
    }))

  test('settings that do not decode exit 3, cores among them', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json': '{"operator": {"mutate": {"cores": 0}}}',
        })
        const code = yield* exitCode([
          '--project',
          root,
          `${root}/src/adult.ts`,
        ])
        expect(code).toBe(3)
      }),
    }))

  test('--cores wins over the cores setting', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json': '{"operator": {"mutate": {"cores": 0}}}',
        })
        const code = yield* exitCode([
          '--project',
          root,
          `${root}/src/adult.ts`,
          '--cores',
          '1',
        ])
        expect(code).toBe(2)
      }),
    }))

  test('a unit that cannot run prints its reason on stderr and exits 4', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'src/a{b,c}.ts': ADULT,
          'src/a{b,c}.test.ts': adultTest([]),
        })
        const code = yield* exitCode([
          '--project',
          root,
          `${root}/src/a{b,c}.ts`,
        ])
        const errors = yield* TestConsole.errorLines
        expect(code).toBe(4)
        expect(errors.join('\n')).toContain(
          'Stryker cannot match the path src/a{b,c}.ts as a glob.'
        )
      }),
    }))

  test('a named file that does not exist exits 1', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const code = yield* exitCode(['--project', root, `${root}/src/gone.ts`])
        expect(code).toBe(1)
      }),
    }))
})

describe('operator mutate, timings', () => {
  test('--timings deals the shards, and --write-timings writes an empty file for a shard with nothing to mutate', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          'package.json': '{"scripts": {"test": "bun test"}}',
          'src/a.ts': ADULT,
          'src/long.ts': ADULT.repeat(5),
          'timings.json':
            '{"version": 1, "units": {"src/a.ts": 9000, "src/long.ts": 10}}',
        })
        const units = ['src/a.ts', 'src/long.ts'].map(unit => `${root}/${unit}`)
        const code = yield* exitCode([
          '--project',
          root,
          ...units,
          '--shard',
          '1/2',
          '--timings',
          `${root}/timings.json`,
        ])
        const text = yield* stdout()
        expect(code).toBe(2)
        expect(text).toStartWith('src/a.ts: untested: ')
        yield* exitCode([
          '--project',
          root,
          `${root}/src/a.ts`,
          '--shard',
          '2/2',
          '--write-timings',
          `${root}/out/ran.json`,
        ])
        const written = yield* Files.readText(`${root}/out/ran.json`)
        expect(written).toEqual(
          Option.some('{\n  "version": 1,\n  "units": {}\n}\n')
        )
      }),
    }))
})

describe('operator mutate, through the bin', () => {
  test('renaming a beside test to an unrelated path lists its former unit', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* consumer({'src/adult.test.ts': WEAK_TEST})
        yield* onFeature(root)
        yield* shell({
          root,
          script: ['git mv src/adult.test.ts src/adult.spec.ts'],
        })
        const result = yield* Subprocess.run({
          cwd: root,
          cmd: [
            process.execPath,
            `${PackageRoot.path}/src/cli.ts`,
            'mutate',
            '--since',
            'main',
          ],
        })
        expect(result.stdout).toContain('src/adult.ts: untested:')
        expect(result.exitCode).toBe(2)
      }),
    }))

  test.each([
    [100, 2],
    [0, 0],
  ] as const)(
    'removing a boundary assertion exposes a survivor with break %i',
    async (threshold, code) =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
            'package.json': `{"scripts":{"test":"bun test"},"operator":{"mutate":{"break":${threshold}}}}`,
          })
          yield* onFeature(root)
          yield* Files.writeText({
            path: `${root}/src/adult.test.ts`,
            text: WEAK_TEST,
          })
          const ran = yield* Subprocess.run({
            cwd: root,
            cmd: [
              process.execPath,
              `${PackageRoot.path}/src/cli.ts`,
              'mutate',
              '--since',
              'main',
            ],
          })
          expect(ran.exitCode).toBe(code)
          expect(ran.stdout).toContain(
            'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'
          )
        }),
      }),
    STRYKER
  )

  test(
    'a test-only edit catches the missing age boundary and verification default without asserting styling or order',
    async () =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.ts': MEMBERS,
            'src/adult.test.ts': adultTest(VERIFIED),
            'stryker.config.json': '{"timeoutMS":60000,"incremental":true}',
          })
          const check = Subprocess.run({
            cmd: [
              process.execPath,
              `${PackageRoot.path}/src/cli.ts`,
              'mutate',
              'src/adult.test.ts',
            ],
            cwd: root,
          })
          const weak = yield* check
          expect(weak.stdout).toContain('selection: focused')
          expect(weak.stdout).toContain('`age >= 18` to `age > 18`')
          expect(weak.stdout).toContain('`false` to `true`')
          expect(weak.stdout).not.toContain('member-list')
          expect(weak.stdout).not.toContain('Zoe')
          yield* Files.writeText({
            path: `${root}/src/adult.test.ts`,
            text: adultTest([
              ...VERIFIED,
              'expect(isAdult(18, true)).toBe(true)',
              'expect(isAdult(19)).toBe(false)',
            ]),
          })
          const strong = yield* check
          expect(strong.stdout).toContain('no survivors in 1 unit')
          expect(strong.exitCode).toBe(0)
          yield* Files.writeText({
            path: `${root}/package.json`,
            text: '{"scripts":{"test":"bun test"},"operator":{"mutate":{"selection":"broad"}}}',
          })
          const broad = yield* check
          expect(broad.stdout).toContain(
            "`['Zoe', 'Ann'].sort()` to `['Zoe', 'Ann']`"
          )
          expect(broad.stdout).toContain('selection: broad')
          expect(broad.exitCode).toBe(2)
        }),
      }),
    STRYKER
  )

  test(
    'a project with no node_modules downloads nothing from the registry',
    async () =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
          })
          const cache = yield* Files.tempFolder
          const requested: string[] = []
          const registry = yield* Effect.acquireRelease(
            Effect.sync(() =>
              Bun.serve({
                port: 0,
                fetch(request) {
                  requested.push(new URL(request.url).pathname)
                  return new Response('not found', {status: 404})
                },
              })
            ),
            server => Effect.promise(async () => server.stop(true))
          )
          const ran = yield* Subprocess.run({
            cmd: [
              process.execPath,
              `${PackageRoot.path}/src/cli.ts`,
              'mutate',
              'src/adult.ts',
            ],
            cwd: root,
            env: {
              BUN_CONFIG_REGISTRY: registry.url.href,
              BUN_INSTALL_CACHE_DIR: cache,
            },
          })
          expect(ran.stderr).toBe('')
          expect(ran.exitCode).toBe(0)
          expect(requested).toEqual([])
        }),
      }),
    STRYKER
  )
})

describe('operator mutate, with a --write-timings path it cannot write', () => {
  test('prints the report before the write fails', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const exit = yield* Effect.exit(
          operator([
            '--project',
            root,
            `${root}/src/adult.ts`,
            '--write-timings',
            `${root}/package.json/timings.json`,
          ])
        )
        const text = yield* stdout()
        expect(text).toStartWith('src/adult.ts: untested: ')
        expect(Exit.hasDies(exit)).toBe(true)
      }),
    }))
})
