import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'
import {mkdir, symlink} from 'node:fs/promises'
import {join} from 'node:path'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {repoRoot} from '../skill-tree.ts'
import {Artifact} from './artifact.ts'

const JSR = {
  name: '@fveracoechea/operator',
  license: 'MIT',
  nodeModulesDir: 'none',
  exports: {'./server': './src/server.ts'},
  publish: {
    include: ['package.json', 'src/**', 'skills/**'],
    exclude: ['src/**/*.test.ts', 'src/**/fixtures/**'],
  },
}

/** A checkout with one file of each kind the publish rules sort. */
const checkout = Effect.fnUntraced(function* () {
  const root = yield* Files.tempFolder
  const files: Record<string, string> = {
    'jsr.json': JSON.stringify(JSR),
    'package.json': JSON.stringify({
      name: '@fveracoechea/operator',
      version: '4.0.0',
      bin: {operator: './src/bin.ts'},
      dependencies: {},
    }),
    'README.md': '# Operator\n',
    'src/server.ts': 'export {}\n',
    'src/server.test.ts': 'export {}\n',
    'src/fixtures/project.ts': 'export {}\n',
    'skills/vendor/mattpocock/domain-modeling/SKILL.md':
      '---\nname: domain-modeling\n---\n',
    'docs/guide.md': '# Guide\n',
    'node_modules/effect/index.js': 'export {}\n',
  }
  yield* Effect.forEach(Object.entries(files), ([path, text]) =>
    Files.writeText({path: join(root, path), text})
  )
  yield* Effect.promise(async () => {
    await mkdir(join(root, 'docs/jsr'), {recursive: true})
    await symlink('../../README.md', join(root, 'docs/jsr/README.md'))
  })
  return root
})

describe('Artifact.stage', () => {
  test('copies the files the publish rules select, the JSR page as README.md, and jsr.json at the package version', async () => {
    await EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* checkout()
        const out = join(yield* Files.tempFolder, 'artifact')

        const staged = yield* Artifact.stage({root, out})

        expect(staged).toEqual({
          out,
          name: '@fveracoechea/operator',
          version: '4.0.0',
        })
        expect(yield* Files.glob({cwd: out, pattern: '**'})).toEqual([
          'README.md',
          'jsr.json',
          'package.json',
          'skills/vendor/mattpocock/domain-modeling/SKILL.md',
          'src/server.ts',
        ])
        expect(yield* Files.readText(join(out, 'README.md'))).toEqual(
          expect.objectContaining({value: '# Operator\n'})
        )
        const jsr: unknown = yield* Effect.promise(() =>
          Bun.file(join(out, 'jsr.json')).json()
        )
        expect(jsr).toEqual({...JSR, version: '4.0.0'})
      }),
    })
  })
})

const Manifest = Schema.Struct({
  bin: Schema.Struct({operator: Schema.String}),
  exports: Schema.Record(
    Schema.String,
    Schema.Struct({default: Schema.String})
  ),
})

describe('the artifact of this checkout', () => {
  test('ships the bin, every export package.json names under the same path, the agents and every skill, and no test file', async () => {
    await EffectTest.runLive({
      effect: Effect.gen(function* () {
        const out = join(yield* Files.tempFolder, 'artifact')
        yield* Artifact.stage({root: repoRoot, out})
        const manifest = yield* Effect.promise(() =>
          Bun.file(join(repoRoot, 'package.json')).json()
        ).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Manifest)))
        const jsr: unknown = yield* Effect.promise(() =>
          Bun.file(join(out, 'jsr.json')).json()
        )
        const shipped = new Set(yield* Files.glob({cwd: out, pattern: '**'}))
        const skills = yield* Files.glob({
          cwd: repoRoot,
          pattern: 'skills/**/SKILL.md',
        })
        const agents = yield* Files.glob({
          cwd: repoRoot,
          pattern: 'opencode/agents/*.md',
        })

        expect(jsr).toMatchObject({
          exports: Object.fromEntries(
            Object.entries(manifest.exports).map(([path, target]) => [
              path,
              target.default,
            ])
          ),
        })
        const needed = [
          manifest.bin.operator,
          ...Object.values(manifest.exports).map(target => target.default),
          ...skills,
          ...agents,
          'docs/adr-guide.md',
          'skills/vendor/mattpocock/domain-modeling/ADR-FORMAT.md',
        ].map(path => path.replace(/^\.\//u, ''))
        expect(needed.filter(path => !shipped.has(path))).toEqual([])
        expect(skills.length).toBeGreaterThan(0)
        expect(agents.length).toBeGreaterThan(0)
        expect(
          [...shipped].filter(path =>
            /\.test\.ts$|\/fixtures\/|^src\/lib\/[a-z]+-test\.ts$/u.test(path)
          )
        ).toEqual([])
      }),
    })
  }, 30_000)
})
