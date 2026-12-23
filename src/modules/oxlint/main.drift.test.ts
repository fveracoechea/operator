import {describe, expect, test} from 'bun:test'
import {Effect, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {ProjectRoot} from '../project/main.ts'
import {Oxlint, OxlintVersion} from './main.ts'

const {layer} = Oxlint

function lockfile(oxlint: string) {
  return `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "app",
      "devDependencies": {
        "oxlint": "${oxlint}",
      },
    },
  },
  "packages": {
    "@oxlint/darwin-arm64": ["@oxlint/darwin-arm64@${oxlint}", "", { "os": "darwin", "cpu": "arm64" }, "sha512-abc"],
    "oxlint": ["oxlint@${oxlint}", "", { "optionalDependencies": { "@oxlint/darwin-arm64": "${oxlint}" }, "bin": { "oxlint": "bin/oxlint" } }, "sha512-def"],
    "zod": ["zod@4.0.0", "", {}, "sha512-ghi"],
  }
}
`
}

const project = Effect.fn('OxlintDriftTest.project')(function* (
  files: Readonly<Record<string, string>>
) {
  const root = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${root}/${path}`, text})
  return ProjectRoot.make(root)
})

function reviewed(installed: string, reviewedVersion: string) {
  return project({
    'bun.lock': lockfile(installed),
    'package.json': `{"name": "app", "reviewed-oxlint-version": "${reviewedVersion}"}`,
  })
}

function version(text: string) {
  return OxlintVersion.make(text)
}

const stdout = Effect.gen(function* () {
  const lines = yield* TestConsole.logLines
  return lines.join('\n')
})

describe('Oxlint.drift', () => {
  test('in sync prints one line naming the three versions', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const oxlint = yield* Oxlint
        yield* oxlint.drift({
          root,
          latest: version('1.84.0'),
          minorThreshold: 5,
        })
        const printed = yield* stdout
        expect(printed).toBe(
          'oxlint is in sync: installed 1.83.0, reviewed 1.83.0, latest 1.84.0.'
        )
      }),
    }))

  test('an installed oxlint that is not the reviewed one fails the check, with the fail report', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.80.0')
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, latest: version('1.83.0'), minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.UnreviewedBump')
        expect(Runtime.getErrorExitCode(error)).toBe(4)
        const printed = yield* stdout
        expect(printed).toBe(
          [
            '## oxlint rule drift detected',
            '',
            '- **Installed oxlint (`1.83.0`) does not match the reviewed version (`1.80.0`).** Review the rule changes, then set `reviewed-oxlint-version` in package.json to `1.83.0`.',
          ].join('\n')
        )
      }),
    }))

  test('a registry the threshold of minors ahead warns, with the warn report', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, latest: version('1.90.0'), minorThreshold: 7})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.FallingBehind')
        expect(Runtime.getErrorExitCode(error)).toBe(5)
        const printed = yield* stdout
        expect(printed).toBe(
          [
            '## oxlint is falling behind',
            '',
            '- **oxlint is 7 minor versions behind** (threshold is 7). Installed `1.83.0`, latest published `1.90.0`.',
          ].join('\n')
        )
      }),
    }))

  test('a registry fewer minors ahead than the threshold is in sync', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const oxlint = yield* Oxlint
        yield* oxlint.drift({
          root,
          latest: version('1.89.0'),
          minorThreshold: 7,
        })
        const printed = yield* stdout
        expect(printed).toStartWith('oxlint is in sync:')
      }),
    }))

  test('a registry a major ahead warns, however few minors it counts', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, latest: version('2.0.0'), minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.FallingBehind')
        const printed = yield* stdout
        expect(printed).toBe(
          [
            '## oxlint is falling behind',
            '',
            '- **oxlint is a major version behind.** Installed `1.83.0`, latest published `2.0.0`.',
          ].join('\n')
        )
      }),
    }))

  test('an unreviewed bump and a registry far ahead print both reports, failures first, and fail as the bump', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.80.0')
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, latest: version('1.95.0'), minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.UnreviewedBump')
        const text = yield* stdout
        expect(text).toStartWith('## oxlint rule drift detected\n\n- ')
        expect(text).toContain(
          '`1.83.0`.\n\n## oxlint is falling behind\n\n- **oxlint is 12 minor versions behind**'
        )
        expect(/^[\u0020-\u007E\n]*$/u.test(text)).toBe(true)
      }),
    }))

  test('a registry on an older major than the installed oxlint does not warn', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('2.0.0', '2.0.0')
        const oxlint = yield* Oxlint
        yield* oxlint.drift({
          root,
          latest: version('1.99.0'),
          minorThreshold: 5,
        })
        const printed = yield* stdout
        expect(printed).toStartWith('oxlint is in sync:')
      }),
    }))

  test('the reviewed version is trimmed before it is compared', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', ' 1.83.0 ')
        const oxlint = yield* Oxlint
        yield* oxlint.drift({
          root,
          latest: version('1.83.0'),
          minorThreshold: 5,
        })
        const printed = yield* stdout
        expect(printed).toBe(
          'oxlint is in sync: installed 1.83.0, reviewed 1.83.0, latest 1.83.0.'
        )
      }),
    }))
})

describe('Oxlint.drift on a project that is not configured', () => {
  const notConfigured = Effect.fn('OxlintDriftTest.notConfigured')(function* (
    files: Readonly<Record<string, string>>
  ) {
    const root = yield* project(files)
    const oxlint = yield* Oxlint
    const error = yield* oxlint
      .drift({root, latest: version('1.83.0'), minorThreshold: 5})
      .pipe(Effect.flip)
    expect(error._tag).toBe('Oxlint.NotConfigured')
    expect(Runtime.getErrorExitCode(error)).toBe(3)
    const logged = yield* TestConsole.logLines
    expect(logged).toEqual([])
    return {root, message: error.message}
  })

  test.each([
    ['no package.json', {'bun.lock': lockfile('1.83.0')}],
    ['no field', {'bun.lock': lockfile('1.83.0'), 'package.json': '{}'}],
    [
      'a blank field',
      {
        'bun.lock': lockfile('1.83.0'),
        'package.json': '{"reviewed-oxlint-version": "  "}',
      },
    ],
    [
      'a field that is not a string',
      {
        'bun.lock': lockfile('1.83.0'),
        'package.json': '{"reviewed-oxlint-version": 1}',
      },
    ],
  ])('%s names the field to add', async (_, files) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {root, message} = yield* notConfigured(files)
        expect(message).toBe(
          [
            `no reviewed oxlint version under ${root}.`,
            'Add a "reviewed-oxlint-version" field to package.json, for example',
            '"reviewed-oxlint-version": "1.85.0", set to the installed oxlint version',
            'once its rule changes are reviewed.',
          ].join('\n')
        )
      }),
    })
  )

  test('a package.json that is not JSON says it could not be read and why, and names no field to add', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {root, message} = yield* notConfigured({
          'bun.lock': lockfile('1.83.0'),
          'package.json': '{"reviewed-oxlint-version": "1.83.0", "name": ',
        })
        expect(message).toBe(
          `could not read package.json under ${root}: Expected a valid JSON string`
        )
      }),
    }))

  test('no bun.lock says so', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {root, message} = yield* notConfigured({
          'package.json': '{"reviewed-oxlint-version": "1.83.0"}',
        })
        expect(message).toBe(`no bun.lock under ${root}`)
      }),
    }))

  test.each([
    ['pins no oxlint', '{"packages": {"zod": ["zod@4.0.0", "", {}, "x"]}}'],
    ['is not JSONC', '{"packages": '],
    ['pins oxlint at no version', '{"packages": {"oxlint": ["oxlint@next"]}}'],
  ])('a bun.lock that %s says it pins no oxlint', async (_, lock) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const {root, message} = yield* notConfigured({
          'bun.lock': lock,
          'package.json': '{"reviewed-oxlint-version": "1.83.0"}',
        })
        expect(message).toBe(`bun.lock under ${root} pins no oxlint`)
      }),
    })
  )
})

/**
 * A Bun that answers `bun info oxlint version` with `body`, and refuses to act
 * as Bun without BUN_BE_BUN, as OpenCode's binary does.
 */
const bunAnswering = Effect.fn('OxlintDriftTest.bunAnswering')(function* (
  body: string
) {
  const folder = yield* Files.tempFolder
  const bun = `${folder}/bun`
  yield* Files.writeText({
    path: bun,
    text: [
      '#!/bin/sh',
      '[ "$BUN_BE_BUN" = 1 ] || { echo "Unrecognized flag: $1" >&2; exit 1; }',
      '[ "$*" = "info oxlint version" ] || { echo "unexpected: $*" >&2; exit 1; }',
      body,
      '',
    ].join('\n'),
  })
  yield* Subprocess.run({cmd: ['chmod', '755', bun]})
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const running = process.execPath
      process.execPath = bun
      return running
    }),
    running =>
      Effect.sync(() => {
        process.execPath = running
      })
  )
})

describe('Oxlint.drift with no latest version given', () => {
  test('asks bun info for the latest oxlint', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        yield* bunAnswering("printf '1.95.0\\n'")
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.FallingBehind')
        const printed = yield* stdout
        expect(printed).toEndWith('latest published `1.95.0`.')
      }),
    }))

  test('a bun info that fails is RegistryUnreachable, with what it said', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.80.0')
        yield* bunAnswering(
          "printf '  ConnectionRefused: view request failed  \\n' >&2; exit 1"
        )
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.RegistryUnreachable')
        expect(Runtime.getErrorExitCode(error)).toBe(2)
        expect(error.message).toBe(
          'bun info oxlint version failed:\nConnectionRefused: view request failed'
        )
        const logged = yield* TestConsole.logLines
        expect(logged).toEqual([])
      }),
    }))

  test('a bun info that answers no version is RegistryUnreachable', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* reviewed('1.83.0', '1.83.0')
        yield* bunAnswering("printf 'next\\n'")
        const oxlint = yield* Oxlint
        const error = yield* oxlint
          .drift({root, minorThreshold: 5})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Oxlint.RegistryUnreachable')
        expect(error.message).toBe(
          'bun info oxlint version failed:\nnot an oxlint version: next'
        )
      }),
    }))
})
