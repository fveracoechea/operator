import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schema} from 'effect'

import {EffectTest} from './effect-test.ts'
import {Files} from './files.ts'
import {PackageRoot} from './package-root.ts'
import {Subprocess} from './subprocess.ts'

const Manifest = Schema.Struct({name: Schema.String, version: Schema.String})

describe('PackageRoot', () => {
  test('is the folder of operator manifest, with no trailing slash', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const manifest = yield* Files.readJson({
          path: `${PackageRoot.path}/package.json`,
          schema: Manifest,
        })
        expect(Option.map(manifest, ({name}) => name)).toEqual(
          Option.some('@fveracoechea/operator')
        )
        expect(PackageRoot.path.endsWith('/')).toBe(false)
      }),
    }))

  test('reads the version from operator manifest', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const manifest = yield* Files.readJson({
          path: `${PackageRoot.path}/package.json`,
          schema: Manifest,
        })
        const version = yield* PackageRoot.version
        expect(Option.some(version)).toEqual(
          Option.map(manifest, current => current.version)
        )
        expect(version).toMatch(/^\d+\.\d+\.\d+/u)
      }),
    }))

  test('builds from source as the version plus the commit of the checkout', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const version = yield* PackageRoot.version
        const head = yield* Subprocess.run({
          cmd: ['git', 'rev-parse', 'HEAD'],
          cwd: PackageRoot.path,
        })
        const build = yield* PackageRoot.build
        expect(build).toBe(`${version}+${head.stdout.trim()}`)
      }),
    }))

  test('builds as the version alone when installed inside another checkout', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const consumer = yield* Files.tempFolder
        const installed = `${consumer}/node_modules/@fveracoechea/operator`
        yield* Files.writeText({
          path: `${installed}/package.json`,
          text: '{"name": "@fveracoechea/operator", "version": "9.8.7"}',
        })
        yield* Subprocess.run({cmd: ['git', 'init', '-q'], cwd: consumer})
        const build = yield* PackageRoot.buildAt(installed)
        expect(build).toBe('9.8.7')
      }),
    }))
})
