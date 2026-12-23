import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'
import {join} from 'node:path'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {repoRoot} from '../skill-tree.ts'
import {Artifact} from './artifact.ts'
import {Smoke} from './smoke.ts'

/** Staging, packing and installing fetch the runtime dependencies from npm. */
const INSTALL = 240_000

/**
 * An artifact with no dependency, whose bin answers `--version` and fails on
 * anything else.
 */
const brokenArtifact = Effect.fnUntraced(function* () {
  const out = yield* Files.tempFolder
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: '@fveracoechea/operator',
      version: '4.0.0',
      bin: {operator: './src/bin.ts'},
      dependencies: {},
    }),
    'jsr.json': JSON.stringify({
      exports: {'./server': './src/bin.ts'},
      publish: {include: ['src/**'], exclude: []},
    }),
    'src/bin.ts': [
      "if (Bun.argv[2] === '--version') console.log('4.0.0')",
      "else { console.error('no such command'); process.exit(1) }",
    ].join('\n'),
  }
  yield* Effect.forEach(Object.entries(files), ([path, text]) =>
    Files.writeText({path: join(out, path), text})
  )
  return out
})

/**
 * An artifact whose bin imports a package but sits outside the `jsr.json`
 * exports, so JSR would ship it with an `npm:` specifier.
 */
const unexportedBinArtifact = Effect.fnUntraced(function* () {
  const out = yield* Files.tempFolder
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: '@fveracoechea/operator',
      version: '4.0.0',
      bin: {operator: './src/bin.ts'},
      dependencies: {effect: '4.1.0'},
    }),
    'jsr.json': JSON.stringify({
      exports: {'./server': './src/server.ts'},
      publish: {include: ['src/**'], exclude: []},
    }),
    'src/server.ts': "export const server: string = 'server'\n",
    'src/bin.ts': [
      "import {Effect} from 'effect'",
      "console.log(Effect.runSync(Effect.succeed('4.0.0')))",
    ].join('\n'),
  }
  yield* Effect.forEach(Object.entries(files), ([path, text]) =>
    Files.writeText({path: join(out, path), text})
  )
  return out
})

describe('Smoke.artifact', () => {
  test('fails naming each module outside the jsr.json exports that imports a package', async () => {
    await EffectTest.runLive({
      effect: Effect.gen(function* () {
        const out = yield* unexportedBinArtifact()

        const failure = yield* Smoke.artifact({out}).pipe(Effect.flip)

        expect(failure).toMatchObject({
          _tag: 'UnexportedImports',
          paths: ['src/bin.ts'],
        })
      }),
    })
  })

  test(
    'fails with the command, its exit code and its stderr when the installed bin fails',
    async () => {
      await EffectTest.runLive({
        effect: Effect.gen(function* () {
          const out = yield* brokenArtifact()

          const failure = yield* Smoke.artifact({out}).pipe(Effect.flip)

          expect(failure).toMatchObject({
            _tag: 'SmokeFailed',
            args: ['--help'],
            exitCode: 1,
            stderr: 'no such command\n',
          })
        }),
      })
    },
    INSTALL
  )

  test(
    'runs operator --version, --help and workflow --help from the artifact of this checkout, installed the way JSR serves it to Bun',
    async () => {
      await EffectTest.runLive({
        effect: Effect.gen(function* () {
          const out = join(yield* Files.tempFolder, 'artifact')
          const {version} = yield* Artifact.stage({root: repoRoot, out})

          const smoked = yield* Smoke.artifact({out})

          expect(smoked.version).toBe(version)
          expect(smoked.runs.map(run => run.args)).toEqual([
            ['--version'],
            ['--help'],
            ['workflow', '--help'],
          ])
          expect(smoked.runs[0]?.stdout).toBe(`${version}\n`)
          expect(smoked.runs[2]?.stdout).toContain('code-review')
        }),
      })
    },
    INSTALL
  )
})
