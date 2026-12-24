import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  guidanceTopic,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const RULE = 'operator(effect-test-runner)'

const STOCK =
  "import {Effect} from 'effect'\n\nconst stock = Effect.succeed(3)\n"

describe('operator/effect-test-runner', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({rules: {'operator/effect-test-runner': 'error'}}),
      files: {
        'src/promise.test.ts': `${STOCK}test('stock', () => Effect.runPromise(stock))\n`,
        'src/sync.test.ts': `${STOCK}test('stock', () => Effect.runSync(stock))\n`,
        'src/exit.spec.ts': `${STOCK}test('stock', () => Effect.runPromiseExit(stock))\n`,
        'src/named.test.ts':
          "import {runPromise} from 'effect/Effect'\n\nexport const run = runPromise\n",
        'src/alias.test.ts':
          "import {Effect as E} from 'effect'\n\ntest('stock', () => E.runPromise(E.succeed(3)))\n",
        'src/namespace-alias.test.ts':
          "import * as E from 'effect/Effect'\n\ntest('stock', () => E.runSync(E.succeed(3)))\n",
        'src/other-alias.test.ts':
          "import {Stream as E} from 'effect'\nimport * as S from 'effect/Stream'\n\ntest('stock', () => [E.runCollect(E.make(3)), S.runCollect(S.make(3))])\n",
        'src/runtime.test.ts':
          "import {ManagedRuntime} from 'effect'\n\nexport const runtime = ManagedRuntime\n",
        'src/runtime-module.test.ts':
          "import * as Runtime from 'effect/ManagedRuntime'\n\nexport const runtime = Runtime\n",
        'src/helper.test.ts': `${STOCK}import {EffectTest} from './effect-test.ts'\n\ntest('stock', () => EffectTest.run({effect: stock}))\n`,
        'src/module.test.mts': `${STOCK}test('stock', () => Effect.runFork(stock))\n`,
        'src/other.test.ts':
          "import {Stream} from 'effect'\n\ntest('stock', () => Stream.runCollect(Stream.make(3)))\n",
        'src/imports.test.ts':
          "import {succeed} from 'effect/Effect'\nimport {runCollect} from 'effect/Stream'\n\nexport const helpers = [succeed, runCollect]\n",
        'src/namespace.test.ts':
          "import * as Effect from 'effect/Effect'\n\nexport const stock = Effect.succeed(3)\n",
        'src/main.ts': `${STOCK}export const main = () => Effect.runPromise(stock)\n`,
        'src/stock.test.js.fixture.ts': `${STOCK}export const main = () => Effect.runPromise(stock)\n`,
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    'src/promise.test.ts',
    'src/sync.test.ts',
    'src/exit.spec.ts',
    'src/named.test.ts',
    'src/module.test.mts',
    'src/alias.test.ts',
    'src/namespace-alias.test.ts',
  ])('%s runs an Effect by hand and fails', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test.each(['src/runtime.test.ts', 'src/runtime-module.test.ts'])(
    '%s builds a ManagedRuntime and fails',
    file => {
      expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
    }
  )

  test('a test that runs through EffectTest passes', () => {
    expect(codesFor(diagnostics, 'src/helper.test.ts', RULE)).toEqual([])
  })

  test('a runner of another module, or another Effect import, passes', () => {
    expect(codesFor(diagnostics, 'src/other.test.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/imports.test.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/other-alias.test.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/namespace.test.ts')).toEqual([])
  })

  test('a program entry, or a file that only looks like a test, may run an Effect', () => {
    expect(codesFor(diagnostics, 'src/main.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/stock.test.js.fixture.ts', RULE)).toEqual(
      []
    )
  })

  test('the message names the runner and the helper and points to the installed guidance', async () => {
    const [message] = messagesFor(diagnostics, 'src/promise.test.ts', RULE)
    expect(message).toContain('`Effect.runPromise`')
    expect(message).toContain('`EffectTest.run`')
    expect(await guidanceTopic(message)).toBe('deep-modules/effect.md')
    const named = messagesFor(diagnostics, 'src/named.test.ts', RULE)
    expect(named).toHaveLength(1)
    expect(named.at(0)).toContain('`Effect.runPromise`')
    expect(
      messagesFor(diagnostics, 'src/runtime.test.ts', RULE).at(0)
    ).toContain('`ManagedRuntime`')
    expect(
      messagesFor(diagnostics, 'src/runtime-module.test.ts', RULE).at(0)
    ).toContain('`ManagedRuntime`')
  })
})
