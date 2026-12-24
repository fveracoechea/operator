import type {OxlintConfig} from 'oxlint'

import {strict} from '@effect/tsgo/oxlint-presets'
import {defineConfig} from 'oxlint'

type EffectFallback = 'promise-host' | 'non-effect'

type BunLint = Pick<
  OxlintConfig,
  'categories' | 'ignorePatterns' | 'settings'
> & {
  rules: NonNullable<OxlintConfig['rules']>
  overrides: {
    files: string[]
    excludeFiles?: string[]
    settings?: {effectFallback?: EffectFallback}
    rules: NonNullable<OxlintConfig['rules']>
  }[]
}

const {lint} = Bun.TOML.parse(
  await Bun.file(new URL('./bunfig.toml', import.meta.url)).text()
) as {lint: BunLint}

/** The Effect rules that `strict` leaves off, from the research on #343. */
const effectAdditions = Object.fromEntries(
  [
    'any-unknown-in-error-context',
    'async-function',
    'crypto-random-uuid',
    'crypto-random-uuid-in-effect',
    'effect-do-notation',
    'effect-try-without-catch',
    'extends-native-error',
    'for-loop-push-to-for-each',
    'global-console',
    'global-console-in-effect',
    'global-date',
    'global-date-in-effect',
    'global-fetch',
    'global-fetch-in-effect',
    'global-json',
    'global-json-in-effect',
    'global-random',
    'global-random-in-effect',
    'global-timers',
    'global-timers-in-effect',
    'instance-of-schema',
    'map-map-error-to-map-both',
    'missed-pipeable-opportunity',
    'missing-concurrency-option',
    'nested-effect-gen-yield',
    'new-promise',
    'node-builtin-import',
    'prefer-barrel-import',
    'prefer-schema-tagged-error',
    'prefer-schema-type-property',
    'process-env',
    'process-env-in-effect',
    'promise-all-in-effect',
    'provide-merge-all-to-array',
    'promise-race-in-effect',
    'schema-sync',
    'service-not-as-class',
    'strict-effect-provide',
    'type-union-to-schema-union',
    'unnecessary-arrow-block',
    'unsafe-effect-type-assertion',
    'yield-in-call-argument',
  ].map(rule => [`effecttsgo/${rule}`, 'error'])
)

function fallbackFiles(kind: EffectFallback) {
  const scope = lint.overrides.find(
    override => override.settings?.effectFallback === kind
  )
  if (scope === undefined)
    throw new Error(`No ${kind} scope in bunfig.toml lint overrides`)
  return scope.files
}

const effectPlugins = [...(strict.plugins ?? [])]

// oxlint-disable-next-line import/no-default-export -- oxlint loads its config from the default export
export default defineConfig({
  categories: lint.categories,
  ignorePatterns: lint.ignorePatterns,
  settings: lint.settings,
  jsPlugins: ['./src/oxlint-plugin.ts'],
  plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'import', 'promise'],
  env: {builtin: true},
  options: {typeAware: true},
  rules: {
    ...lint.rules,
    'operator/disable-reason': 'error',
    'operator/jsdoc-only': 'error',
  },
  overrides: [
    ...lint.overrides.map(({files, excludeFiles, rules}) => ({
      files: excludeFiles?.map(pattern => `!${pattern}`) ?? files,
      rules,
    })),
    {
      files: ['tooling/**'],
      rules: {'operator/jsdoc-only': 'error'},
    },
    {
      files: ['tooling/vendor-sources.ts'],
      rules: {'operator/jsdoc-only': 'off'},
    },
    {
      files: ['src/**'],
      plugins: effectPlugins,
      rules: {
        ...strict.rules,
        ...effectAdditions,
        'effecttsgo/deterministic-keys': 'off',
        'typescript/no-unsafe-type-assertion': 'error',
      },
    },
    {
      files: fallbackFiles('promise-host'),
      plugins: effectPlugins,
      rules: {
        'effecttsgo/async-function': 'off',
        'effecttsgo/new-promise': 'off',
        'effecttsgo/global-console': 'off',
        'effecttsgo/global-timers': 'off',
      },
    },
    {
      files: ['src/**/*.test.ts'],
      plugins: effectPlugins,
      rules: {
        'effecttsgo/effect-fn-opportunity': 'off',
      },
    },
    {
      files: fallbackFiles('non-effect'),
      plugins: effectPlugins,
      rules: {
        'effecttsgo/async-function': 'off',
        'effecttsgo/new-promise': 'off',
        'effecttsgo/crypto-random-uuid': 'off',
        'effecttsgo/global-console': 'off',
        'effecttsgo/global-date': 'off',
        'effecttsgo/global-fetch': 'off',
        'effecttsgo/global-json': 'off',
        'effecttsgo/global-random': 'off',
        'effecttsgo/global-timers': 'off',
        'effecttsgo/node-builtin-import': 'off',
        'effecttsgo/process-env': 'off',
        'effecttsgo/schema-sync': 'off',
      },
    },
    {
      // Bun has no mkdtemp, utimes, lstat, readdir, readlink, realpath or path API, and
      // its write takes no file mode, so `Files` wraps the Node ones Bun
      // implements, once.
      files: ['src/lib/files.ts'],
      plugins: effectPlugins,
      rules: {'effecttsgo/node-builtin-import': 'off'},
    },
  ],
})
