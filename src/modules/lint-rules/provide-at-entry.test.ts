import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const PROVIDE = 'operator(provide-at-entry)'

const EFFECT = "import {Context, Effect, Layer} from 'effect'\n"

const CALLS = {
  provide:
    'export const run = Effect.succeed(1).pipe(Effect.provide(Layer.empty))\n',
  'provide-context':
    'export const run = Effect.succeed(1).pipe(Effect.provideContext(Context.empty()))\n',
  'run-promise': 'export const run = Effect.runPromise(Effect.succeed(1))\n',
  'run-sync': "export const run = Effect['runSync'](Effect.succeed(1))\n",
  'run-fork': 'export const run = Effect.runFork(Effect.succeed(1))\n',
}

/** Calls any file may make: a Layer's own wiring and a setting's override. */
const ALLOWED = `export class Git extends Context.Service<Git, {}>()('app/modules/git/Git') {
  static readonly layer = Layer.succeed(this, {}).pipe(Layer.provide(Layer.empty))
}
export const run = Effect.succeed(1).pipe(Effect.provideService(Git, {}))
`

/** Other ways to reach a banned call, each through a real `effect` import. */
const IMPORTED = {
  alias:
    "import {Effect as E, Layer} from 'effect'\nexport const run = E.succeed(1).pipe(E.provide(Layer.empty))\n",
  'package-namespace':
    "import * as Fx from 'effect'\nexport const run = Fx.Effect.runPromise(Fx.Effect.succeed(1))\n",
  'module-namespace':
    "import * as Effect from 'effect/Effect'\nexport const run = Effect.runSync(Effect.succeed(1))\n",
  named:
    "import {runPromise, succeed} from 'effect/Effect'\nexport const run = runPromise(succeed(1))\n",
  destructured:
    "import {Effect} from 'effect'\nconst {runFork} = Effect\nexport const run = runFork(Effect.succeed(1))\n",
  runtime:
    "import {Layer, ManagedRuntime} from 'effect'\nexport const runtime = ManagedRuntime.make(Layer.empty)\n",
}

/** Files that name `Effect` and never import it from `effect`. */
const FOREIGN = {
  local:
    'const Effect = {provide(value: number) {\n  return value\n}, runSync() {}}\nEffect.runSync()\nexport const run = Effect.provide(1)\n',
  package:
    "import {Effect} from 'other-effects'\nexport const run = Effect.runPromise(Effect.provide(1))\n",
  type: "import type {Effect} from 'effect'\nexport type Run = Effect.Effect<number>\n",
}

const LAYER_WIRING = `${EFFECT}export const layer = Layer.empty.pipe(Layer.provide(Layer.empty))\n`

function variants(prefix: string, texts: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(texts).map(([name, text]) => [
      `src/modules/git/${prefix}-${name}.ts`,
      text,
    ])
  )
}

function filesIn(folder: string) {
  return Object.fromEntries(
    Object.entries(CALLS).map(([name, text]) => [
      `${folder}/${name}.ts`,
      `${EFFECT}${text}`,
    ])
  )
}

describe('operator/provide-at-entry', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {
          operator: {
            workflowRoots: ['src/workflows'],
            exclusions: ['src/modules/git/generated'],
          },
        },
      }),
      files: {
        ...filesIn('src/modules/git'),
        ...filesIn('src/modules/git/sub'),
        ...filesIn('src/modules/git/generated'),
        ...filesIn('src/workflows'),
        ...filesIn('src/entry'),
        ...filesIn('src/lib'),
        'src/modules/git/main.ts': `${EFFECT}${ALLOWED}`,
        'src/lib/effect-operations.ts': `${EFFECT}${CALLS['provide-context']}`,
        'src/lib/nested/effect-operations.ts': `${EFFECT}${CALLS['provide-context']}`,
        'tooling/script.ts': `${EFFECT}${CALLS['provide-context']}`,
        ...variants('imported', IMPORTED),
        ...variants('foreign', FOREIGN),
        'src/modules/git/wiring.ts': LAYER_WIRING,
        'src/modules/git/wiring.test.ts': LAYER_WIRING,
        'src/entry/wiring.ts': LAYER_WIRING,
      },
    })
    diagnostics = await lint(project)
  })

  test.each(
    ['src/modules/git', 'src/modules/git/sub', 'src/workflows'].flatMap(
      folder => Object.keys(CALLS).map(name => `${folder}/${name}.ts`)
    )
  )('%s provides or runs an Effect and fails', file => {
    expect(codesFor(diagnostics, file, PROVIDE)).toEqual([PROVIDE])
  })

  test.each(['src/entry', 'src/lib'])(
    'a file in %s provides Layers and runs Effects, and fails only on provideContext',
    folder => {
      for (const name of Object.keys(CALLS))
        expect(codesFor(diagnostics, `${folder}/${name}.ts`, PROVIDE)).toEqual(
          name === 'provide-context' ? [PROVIDE] : []
        )
    }
  )

  test('Layer.provide in a service class and Effect.provideService pass', () => {
    expect(codesFor(diagnostics, 'src/modules/git/main.ts', PROVIDE)).toEqual(
      []
    )
  })

  test('only effect-operations.ts at the library root provides a captured context', () => {
    expect(
      codesFor(diagnostics, 'src/lib/effect-operations.ts', PROVIDE)
    ).toEqual([])
    expect(
      codesFor(diagnostics, 'src/lib/nested/effect-operations.ts', PROVIDE)
    ).toEqual([PROVIDE])
  })

  test('a file outside the application roots is not checked', () => {
    expect(codesFor(diagnostics, 'tooling/script.ts', PROVIDE)).toEqual([])
  })

  test.each(Object.keys(CALLS))(
    'the %s call in a folder under exclusions is not checked',
    name => {
      expect(
        codesFor(diagnostics, `src/modules/git/generated/${name}.ts`, PROVIDE)
      ).toEqual([])
    }
  )

  test.each(Object.keys(IMPORTED))(
    'the %s way to reach a banned call fails in a module',
    name => {
      expect(
        codesFor(diagnostics, `src/modules/git/imported-${name}.ts`, PROVIDE)
      ).toEqual([PROVIDE])
    }
  )

  test.each(Object.keys(FOREIGN))(
    'the %s file names Effect without importing it from effect and passes',
    name => {
      expect(
        codesFor(diagnostics, `src/modules/git/foreign-${name}.ts`, PROVIDE)
      ).toEqual([])
    }
  )

  test('Layer.provide outside a service class fails in a module and passes in its test and at an entry', () => {
    const messages = messagesFor(
      diagnostics,
      'src/modules/git/wiring.ts',
      PROVIDE
    )
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('only in a service class')
    for (const file of [
      'src/modules/git/wiring.test.ts',
      'src/entry/wiring.ts',
    ])
      expect(codesFor(diagnostics, file, PROVIDE)).toEqual([])
  })

  test('each message ends with the topic that explains the fix', async () => {
    for (const name of Object.keys(CALLS))
      expect(
        messagesFor(diagnostics, `src/workflows/${name}.ts`, PROVIDE).at(0)
      ).toEndWith('See the `deep-modules` skill, topic `effect.md`.')
    expect(
      await Bun.file('skills/tooling/deep-modules/effect.md').text()
    ).toContain('`operator/provide-at-entry`')
  })
})
