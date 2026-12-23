import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {ProjectRoot} from '../project/main.ts'
import {Oxlint} from './main.ts'

interface ProjectInput {
  readonly files: Readonly<Record<string, string>>
  readonly packages?: readonly string[]
}

const PLUGIN = `${PackageRoot.path}/src/oxlint-plugin.ts`

/**
 * A project outside operator with oxlint linked in, so oxlint finds no file of
 * operator to lint.
 */
const project = Effect.fn('OxlintTest.project')(function* (
  input: ProjectInput
) {
  const {files, packages = ['oxlint']} = input
  const folder = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${folder}/${path}`, text})
  for (const name of packages)
    yield* Subprocess.run({
      cmd: [
        'bash',
        '-ec',
        `mkdir -p "$(dirname node_modules/${name})" && ln -s "${PackageRoot.path}/node_modules/${name}" node_modules/${name}`,
      ],
      cwd: folder,
    })
  return ProjectRoot.make(folder)
})

const {layer} = Oxlint

const OVERRIDES = `{
  "jsPlugins": ["${PLUGIN}"],
  "rules": {
    "eqeqeq": "error",
    "no-console": "off",
    "typescript/no-unused-vars": "warn",
    "operator/jsdoc-only": "error"
  },
  "overrides": [
    {
      "files": ["**/*.test.ts", "scripts/**"],
      "rules": {"no-unused-vars": "off", "operator/jsdoc-only": "off"}
    }
  ]
}`

describe('Oxlint.rules', () => {
  test('a built-in rule is on or off as oxlint resolves it, under any of its names', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({files: {'.oxlintrc.json': OVERRIDES}})
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        expect(rules.config).toBe('.oxlintrc.json')
        expect(rules.isOn('eqeqeq')).toBe(true)
        expect(rules.isOn('eslint/eqeqeq')).toBe(true)
        expect(rules.isOn('no-console')).toBe(false)
        expect(rules.isOn('typescript/no-unused-vars')).toBe(true)
        expect(rules.isOn('@typescript-eslint/no-unused-vars')).toBe(true)
        expect(rules.isOn('import/no-cycle')).toBe(false)
      }),
    }))

  test('a JS plugin rule is read from the config file, and an override turns rules off for its files', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({files: {'.oxlintrc.json': OVERRIDES}})
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        expect(rules.isOn('operator/jsdoc-only')).toBe(true)
        expect(rules.offFor('operator/jsdoc-only')).toEqual([
          '**/*.test.ts',
          'scripts/**',
        ])
        expect(rules.offFor('typescript/no-unused-vars')).toEqual([
          '**/*.test.ts',
          'scripts/**',
        ])
        expect(rules.offFor('eqeqeq')).toEqual([])
      }),
    }))

  test('says why lint does not enforce a rule everywhere, and nothing for one it does', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({files: {'.oxlintrc.json': OVERRIDES}})
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        const fix = 'write the section as prose with no `Enforced by:` mark'
        expect(rules.notEnforced('eqeqeq')).toEqual(Option.none())
        expect(rules.notEnforced('import/no-cycle')).toEqual(
          Option.some(
            `\`import/no-cycle\` is not on in .oxlintrc.json. Turn the rule on, or ${fix}.`
          )
        )
        expect(rules.notEnforced('operator/jsdoc-only')).toEqual(
          Option.some(
            `An override in .oxlintrc.json or one of its \`extends\` turns \`operator/jsdoc-only\` off for \`**/*.test.ts\`, \`scripts/**\`. Take the rule out of the override, or ${fix}.`
          )
        )
      }),
    }))

  test('reads oxlint.config.ts first, with its spread of a shared config', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            '.oxlintrc.json': '{"rules": {"eqeqeq": "off"}}',
            'shared.ts': `export const shared = {jsPlugins: ['${PLUGIN}'], rules: {'operator/jsdoc-only': 'error'}}\n`,
            'oxlint.config.ts': `import {shared} from './shared.ts'\nexport default {...shared, rules: {...shared.rules, eqeqeq: 'error'}}\n`,
          },
        })
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        expect(rules.config).toBe('oxlint.config.ts')
        expect(rules.isOn('eqeqeq')).toBe(true)
        expect(rules.isOn('operator/jsdoc-only')).toBe(true)
      }),
    }))

  test('reads the Effect rules through effect-tsgo in a project that has @effect/tsgo', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            '.oxlintrc.json':
              '{"plugins": ["effecttsgo"], "rules": {"effecttsgo/async-function": "error", "eqeqeq": "error"}}',
          },
          packages: ['oxlint', '@effect/tsgo'],
        })
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        expect(rules.isOn('effecttsgo/async-function')).toBe(true)
        expect(rules.isOn('eqeqeq')).toBe(true)
      }),
    }))

  test('fails with NoConfig, NotInstalled or PrintConfigFailed, each saying why', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const none = yield* project({files: {}})
        const notInstalled = yield* project({
          files: {'.oxlintrc.json': '{}'},
          packages: [],
        })
        const broken = yield* project({
          files: {'.oxlintrc.json': '{"rules": {"nope/nope": "error"}}'},
        })
        const oxlint = yield* Oxlint
        const [noConfig, missing, printFailed] = yield* Effect.forEach(
          [none, notInstalled, broken],
          root => oxlint.rules({root}).pipe(Effect.asVoid, Effect.flip),
          {concurrency: 'unbounded'}
        )
        expect(noConfig._tag).toBe('Oxlint.NoConfig')
        expect(noConfig.message).toBe(
          'no oxlint config, such as oxlint.config.ts, .oxlintrc.json, .oxlintrc.jsonc'
        )
        expect(missing._tag).toBe('Oxlint.NotInstalled')
        expect(missing.message).toBe('oxlint is not installed in node_modules')
        expect(printFailed._tag).toBe('Oxlint.PrintConfigFailed')
        expect(printFailed.message).toContain(
          "oxlint --print-config failed: Failed to parse oxlint configuration file. x Plugin 'nope' not found"
        )
      }),
    }))
})

describe('Oxlint.layout', () => {
  test('is the settings.operator of the config file, with absolute paths and the defaults filled in', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'shared.ts': `export const shared = {settings: {operator: {moduleRoots: ['app/modules']}}}\n`,
            'oxlint.config.ts': `import {shared} from './shared.ts'\nexport default {...shared, settings: {operator: {...shared.settings.operator, capabilities: ['git']}}}\n`,
          },
          packages: [],
        })
        const oxlint = yield* Oxlint
        const found = yield* oxlint.layout({root})
        const layout = Option.getOrThrow(found)
        expect(layout.moduleRoots).toEqual([`${root}/app/modules`])
        expect(layout.libraryRoots).toEqual([`${root}/src/lib`])
        expect(layout.capabilities).toEqual(['git'])
      }),
    }))

  test('is none with no oxlint config, or a config that sets no settings.operator', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const none = yield* project({files: {}, packages: []})
        const unset = yield* project({
          files: {'.oxlintrc.json': '{"settings": {"react": {}}}'},
          packages: [],
        })
        const oxlint = yield* Oxlint
        const layouts = yield* Effect.forEach(
          [none, unset],
          root => oxlint.layout({root}),
          {concurrency: 'unbounded'}
        )
        expect(layouts).toEqual([Option.none(), Option.none()])
      }),
    }))

  test('fails with InvalidLayout on an unknown key, and ConfigUnreadable on a config that does not parse', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const unknown = yield* project({
          files: {
            '.oxlintrc.json':
              '{"settings": {"operator": {"moduleRoot": "src"}}}',
          },
          packages: [],
        })
        const broken = yield* project({
          files: {'.oxlintrc.json': '{"settings": '},
          packages: [],
        })
        const oxlint = yield* Oxlint
        const [invalid, unreadable] = yield* Effect.forEach(
          [unknown, broken],
          root => oxlint.layout({root}).pipe(Effect.flip),
          {concurrency: 'unbounded'}
        )
        expect(invalid._tag).toBe('Oxlint.InvalidLayout')
        expect(invalid.message).toStartWith(
          'settings.operator in .oxlintrc.json is not valid: '
        )
        expect(invalid.message).toContain('moduleRoot')
        expect(unreadable._tag).toBe('Project.ConfigUnreadable')
      }),
    }))
})

/** OpenCode's binary refuses oxlint's flags as its own unless BUN_BE_BUN is set. */
const HOST = `#!/bin/sh
[ "$BUN_BE_BUN" = 1 ] || { echo "Unrecognized flag: $2 in command opencode" >&2; exit 1; }
exec '${process.execPath}' "$@"
`

/** Runs operator as if inside such a binary until the scope closes. */
const insideHost = Effect.gen(function* () {
  const folder = yield* Files.tempFolder
  const host = `${folder}/opencode`
  yield* Files.writeText({path: host, text: HOST})
  yield* Subprocess.run({cmd: ['chmod', '755', host]})
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const bun = process.execPath
      process.execPath = host
      return bun
    }),
    bun =>
      Effect.sync(() => {
        process.execPath = bun
      })
  )
})

describe('Oxlint.rules under a host binary that is Bun only with BUN_BE_BUN', () => {
  test('the printed config is read', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {'.oxlintrc.json': '{"rules": {"eqeqeq": "error"}}'},
        })
        yield* insideHost
        const oxlint = yield* Oxlint
        const rules = yield* oxlint.rules({root})
        expect(rules.isOn('eqeqeq')).toBe(true)
      }),
    }))
})
