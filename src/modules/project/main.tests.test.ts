import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Project} from './main.ts'

/** The test scripts a project folder with this `package.json` text publishes. */
async function testScriptsOf(manifest: Option.Option<string>) {
  return EffectTest.runLive({
    layer: Project.layer,
    effect: Effect.gen(function* () {
      const root = yield* Files.tempFolder
      if (Option.isSome(manifest))
        yield* Files.writeText({
          path: `${root}/package.json`,
          text: manifest.value,
        })
      const project = yield* Project
      return yield* project.testScripts(root)
    }),
  })
}

function manifestWith(scripts: string) {
  return Option.some(`{"name": "consumer", "scripts": ${scripts}}`)
}

describe('Project.testScripts', () => {
  test('reads the test script, trimmed', async () => {
    expect(
      await testScriptsOf(manifestWith('{"test": "  bun test --isolate \\n"}'))
    ).toEqual(
      Option.some({test: 'bun test --isolate', testFile: Option.none()})
    )
  })

  test('reads the test:file script beside it', async () => {
    expect(
      await testScriptsOf(
        manifestWith('{"test": "bun test .", "test:file": "bun test"}')
      )
    ).toEqual(
      Option.some({test: 'bun test .', testFile: Option.some('bun test')})
    )
  })

  test.each([
    ['blank', '"  "'],
    ['not a string', '3'],
  ])('a %s test:file script is none', async (_kind, testFile) => {
    expect(
      await testScriptsOf(
        manifestWith(`{"test": "bun test", "test:file": ${testFile}}`)
      )
    ).toEqual(Option.some({test: 'bun test', testFile: Option.none()}))
  })

  test.each([
    ['no package.json', Option.none()],
    ['a package.json that is not JSON', Option.some('{')],
    ['no scripts', Option.some('{"name": "consumer"}')],
    ['no test script', manifestWith('{"lint": "oxlint"}')],
    ['a blank test script', manifestWith('{"test": " "}')],
  ])('%s publishes no test script', async (_kind, manifest) => {
    expect(await testScriptsOf(manifest)).toEqual(Option.none())
  })
})

async function unitsOf(path: string) {
  return EffectTest.run({
    layer: Project.layer,
    effect: Effect.gen(function* () {
      const project = yield* Project
      return yield* project.unitsOfTest(path)
    }),
  })
}

describe('Project.unitsOfTest', () => {
  test('a test names the unit of its stem, in its own folder', async () => {
    const units = await unitsOf('src/lib/a.test.ts')
    expect(units).toContain('src/lib/a.ts')
    expect(units).not.toContain('src/a.ts')
  })

  test('a test names a unit with another code extension than its own', async () => {
    expect(await unitsOf('src/a.test.tsx')).toContain('src/a.ts')
  })

  test('a test at the root names a unit at the root', async () => {
    expect(await unitsOf('a.test.ts')).toEqual([
      'a.ts',
      'a.tsx',
      'a.js',
      'a.jsx',
      'a.mjs',
      'a.cjs',
    ])
  })

  test('a variant suite also names the unit without its last dot segment', async () => {
    const units = await unitsOf('src/a.dev-server.test.tsx')
    expect(units).toContain('src/a.dev-server.ts')
    expect(units).toContain('src/a.ts')
    expect(units).not.toContain('src/a.dev-server.test.ts')
  })

  test('a test of a dotfile names the dotfile, never a bare extension', async () => {
    const units = await unitsOf('src/.env.test.ts')
    expect(units).toContain('src/.env.ts')
    expect(units).not.toContain('src/.ts')
  })

  test('a file that is not a test names no unit', async () => {
    expect(await unitsOf('src/a.ts')).toEqual([])
    expect(await unitsOf('src/a.test.md')).toEqual([])
    expect(await unitsOf('src/.test.ts')).toEqual([])
  })
})
