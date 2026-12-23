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

describe('Smoke.artifact', () => {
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
