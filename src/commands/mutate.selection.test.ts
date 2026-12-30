import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {consumer, project, STRYKER} from '../fixtures/mutation-testing.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'

function mutate(cwd: string) {
  return Subprocess.run({
    cwd,
    cmd: [
      process.execPath,
      `${PackageRoot.path}/src/cli.ts`,
      'mutate',
      'src/adult.ts',
    ],
  })
}

describe('operator mutate, mutation selection', () => {
  test('an unsupported mutation selection exits 3 and names the setting', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json': '{"operator":{"mutate":{"selection":"focussed"}}}',
        })
        const result = yield* mutate(root)
        expect(result.exitCode).toBe(3)
        expect(result.stderr).toContain('selection')
      }),
    }))

  test.each([
    [
      'stryker.config.json',
      '{"timeoutMS":60000,"mutator":{"excludedMutations":["BooleanLiteral"]}}',
    ],
    [
      '.stryker.conf.mjs',
      'export default {timeoutMS:60000, mutator:{excludedMutations:["BooleanLiteral"]}}',
    ],
  ])(
    'focused mutation keeps the BooleanLiteral exclusion from %s',
    async (file, config) =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const root = yield* project({
            'package.json': '{"scripts":{"test":"bun test"}}',
            'src/adult.ts': 'export const accepted = false\n',
            'src/adult.test.ts':
              "import {expect, test} from 'bun:test'\ntest('sanity', () => expect(1).toBe(1))\n",
            [file]: config,
          })
          const result = yield* mutate(root)
          expect(result.stdout).toContain('no survivors in 1 unit')
          expect(result.exitCode).toBe(0)
        }),
      }),
    STRYKER
  )
})
