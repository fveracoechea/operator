/* oxlint-disable max-lines -- one rule setting per line, which splitting would only scatter */
import type {OxlintConfig} from 'oxlint'

import {strict} from '@effect/tsgo/oxlint-presets'
import {defineConfig} from 'oxlint'

import {oxlintConfig} from './src/oxlint.ts'

type Severity = 'off' | 'warn' | 'error'
type RuleSetting = Severity | [Severity, ...unknown[]]
type Rules = NonNullable<OxlintConfig['rules']>

const rules: Record<string, RuleSetting> = {
  ...oxlintConfig.rules,

  complexity: ['error', {max: 14}],
  'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
  'unicorn/no-abusive-eslint-disable': 'error',

  // Operator is a CLI with no env schema. The scripts, fixtures and tests that
  // stand in for a process read the process env directly. `Subprocess` hands operator's
  // env to every child it starts. `AgentHost` points OpenCode's home at its
  // own folder through the one variable OpenCode reads it from, and keeps
  // secret-named values out of its logs.
  'operator/env-through-schema': [
    'error',
    {
      allowFiles: [
        'src/lib/subprocess.ts',
        'src/modules/agent-host/environment.ts',
        'tooling/**',
        '**/*.test.ts',
      ],
    },
  ],
  'operator/effect-test-runner': 'error',

  ////////////
  // eslint //
  ////////////

  'accessor-pairs': 'error',
  'array-callback-return': 'error',
  'default-case': ['error', {commentPattern: '^skip\\sdefault'}],
  'default-case-last': 'error',
  eqeqeq: 'error',
  'max-lines': ['warn', {max: 400, skipBlankLines: true, skipComments: false}],
  'no-array-constructor': 'error',
  'no-await-in-loop': 'error',
  'no-bitwise': 'warn',
  'no-else-return': 'error',
  'no-empty': 'error',
  'no-empty-function': 'warn',
  'no-extend-native': 'error',
  'no-extra-bind': 'error',
  'no-fallthrough': 'error',
  'no-implicit-coercion': [
    'error',
    {boolean: false, number: false, string: true},
  ],
  'no-labels': 'error',
  'no-multi-assign': 'error',
  'no-negated-condition': 'warn',
  'no-new-func': 'error',
  'no-object-constructor': 'error',
  'no-promise-executor-return': 'error',
  'no-proto': 'error',
  'no-return-assign': 'error',
  'no-script-url': 'error',
  'no-sequences': 'error',
  'no-shadow': 'warn',
  'no-template-curly-in-string': 'warn',
  'no-unexpected-multiline': 'warn',
  'no-unneeded-ternary': 'warn',
  'no-var': 'error',
  'object-shorthand': 'warn',
  'prefer-const': 'warn',
  'prefer-destructuring': 'warn',
  'prefer-object-has-own': 'warn',
  'prefer-rest-params': 'error',
  'preserve-caught-error': 'error',
  radix: 'error',
  'sort-imports': ['error', {ignoreDeclarationSort: true}],
  'symbol-description': 'error',
  yoda: 'error',

  ////////////////
  // typescript //
  ////////////////

  'typescript/adjacent-overload-signatures': 'error',
  'typescript/array-type': ['warn', {default: 'array', readonly: 'array'}],
  'typescript/ban-ts-comment': [
    'error',
    {
      'ts-check': false,
      'ts-nocheck': false,
      'ts-expect-error': 'allow-with-description',
      'ts-ignore': false,
    },
  ],
  'typescript/consistent-indexed-object-style': ['error', 'record'],
  'typescript/consistent-type-definitions': ['error', 'interface'],
  'typescript/consistent-type-exports': 'error',
  'typescript/dot-notation': 'error',
  'typescript/no-confusing-non-null-assertion': 'error',
  'typescript/no-empty-interface': 'error',
  'typescript/no-empty-object-type': 'error',
  'typescript/no-explicit-any': ['error', {fixToUnknown: true}],
  'typescript/no-import-type-side-effects': 'error',
  'typescript/no-inferrable-types': 'error',
  'typescript/no-non-null-assertion': 'error',
  'typescript/no-require-imports': 'error',
  'typescript/prefer-for-of': 'warn',
  'typescript/prefer-nullish-coalescing': 'warn',
  'typescript/prefer-optional-chain': 'warn',
  'typescript/prefer-reduce-type-parameter': 'error',
  'typescript/prefer-ts-expect-error': 'error',
  'typescript/unified-signatures': 'error',

  /////////////
  // unicorn //
  /////////////

  'unicorn/error-message': 'error',
  'unicorn/explicit-timer-delay': ['error', 'always'],
  'unicorn/import-style': [
    'error',
    {checkExportFrom: true, checkImport: false},
  ],
  'unicorn/new-for-builtins': 'error',
  'unicorn/no-anonymous-default-export': 'error',
  'unicorn/no-instanceof-array': 'error',
  'unicorn/no-lonely-if': 'error',
  'unicorn/no-new-buffer': 'error',
  'unicorn/no-typeof-undefined': 'error',
  'unicorn/no-useless-iterator-to-array': 'error',
  'unicorn/prefer-array-find': 'error',
  'unicorn/prefer-array-some': 'error',
  'unicorn/prefer-at': 'error',
  'unicorn/prefer-date-now': 'error',
  'unicorn/prefer-default-parameters': 'error',
  'unicorn/prefer-export-from': 'error',
  'unicorn/prefer-global-this': 'error',
  'unicorn/prefer-includes': 'error',
  'unicorn/prefer-logical-operator-over-ternary': 'error',
  'unicorn/prefer-math-min-max': 'error',
  'unicorn/prefer-node-protocol': 'error',
  'unicorn/prefer-single-call': 'error',
  'unicorn/prefer-string-replace-all': 'error',
  'unicorn/prefer-string-trim-start-end': 'error',
  'unicorn/prefer-ternary': 'error',
  'unicorn/require-number-to-fixed-digits-argument': 'error',
  'unicorn/switch-case-braces': ['error', 'avoid'],
  'unicorn/text-encoding-identifier-case': 'error',
  'unicorn/throw-new-error': 'error',

  /////////
  // oxc //
  /////////

  'oxc/branches-sharing-code': 'error',
  'oxc/misrefactored-assign-op': 'error',
  'oxc/no-accumulating-spread': 'error',
  'oxc/no-barrel-file': 'error',
  'oxc/no-const-enum': 'error',

  ////////////
  // import //
  ////////////

  'import/consistent-type-specifier-style': ['error', 'prefer-top-level'],
  'import/default': 'error',
  'import/export': 'error',
  'import/newline-after-import': 'error',
  'import/no-absolute-path': 'error',
  'import/no-cycle': 'error',
  'import/no-default-export': 'error',
  'import/no-duplicates': 'error',
  'import/no-empty-named-blocks': 'error',
  'import/no-mutable-exports': 'error',
  'import/no-self-import': 'error',
  'import/no-unassigned-import': 'error',
  // Off on purpose. The rule guards a repo that mixes CommonJS and ESM, by
  // asking every file to carry an import or an export. This repo sets
  // `"type": "module"` in package.json, so every file is already
  // unambiguously a module and the rule can only report false positives.
  // The bin entry `src/cli.ts` is the standing example: it exports nothing on
  // purpose, because nothing imports a bin.
  'import/unambiguous': 'off',

  /////////////
  // promise //
  /////////////

  'promise/always-return': 'warn',
  'promise/no-multiple-resolved': 'error',
  'promise/no-nesting': 'error',
  'promise/no-new-statics': 'error',
  'promise/no-promise-in-callback': 'error',
  'promise/no-return-in-finally': 'error',
  'promise/no-return-wrap': 'error',
  'promise/param-names': 'error',
  'promise/prefer-catch': 'error',
}

/**
 * The type-aware rules that the rules above or the correctness category turn
 * on, which run in `src/` only, so the folders the rebuild deletes keep the
 * findings they had before type-aware lint.
 */
const typeAwareOutsideSrc = [
  'typescript/await-thenable',
  'typescript/consistent-type-exports',
  'typescript/dot-notation',
  'typescript/no-array-delete',
  'typescript/no-base-to-string',
  'typescript/no-duplicate-type-constituents',
  'typescript/no-floating-promises',
  'typescript/no-for-in-array',
  'typescript/no-implied-eval',
  'typescript/no-meaningless-void-operator',
  'typescript/no-misused-spread',
  'typescript/no-redundant-type-constituents',
  'typescript/no-unsafe-unary-minus',
  'typescript/no-useless-default-assignment',
  'typescript/prefer-nullish-coalescing',
  'typescript/prefer-optional-chain',
  'typescript/prefer-reduce-type-parameter',
  'typescript/require-array-sort-compare',
  'typescript/restrict-template-expressions',
  'typescript/unbound-method',
]

/** A warning never reaches an agent, so in `src/` each rule above is an error. */
function asErrors(settings: Record<string, RuleSetting>) {
  return Object.fromEntries(
    Object.entries(settings)
      .filter(([, setting]) => [setting].flat()[0] === 'warn')
      .map(([rule, setting]) => [
        rule,
        typeof setting === 'string' ? 'error' : ['error', ...setting.slice(1)],
      ])
  )
}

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

/** The type-aware and plain rules the research on #343 adds. */
const additions: Record<string, RuleSetting> = {
  'typescript/consistent-return': 'error',
  'typescript/no-confusing-void-expression': 'error',
  'typescript/no-deprecated': 'error',
  'typescript/no-misused-promises': 'error',
  'typescript/no-unnecessary-boolean-literal-compare': 'error',
  'typescript/no-unnecessary-template-expression': 'error',
  'typescript/no-unnecessary-type-arguments': 'error',
  'typescript/no-unnecessary-type-assertion': 'error',
  'typescript/no-unnecessary-type-conversion': 'error',
  'typescript/no-unnecessary-type-parameters': 'error',
  'typescript/no-unsafe-argument': 'error',
  'typescript/no-unsafe-assignment': 'error',
  'typescript/no-unsafe-call': 'error',
  'typescript/no-unsafe-member-access': 'error',
  'typescript/no-unsafe-return': 'error',
  'typescript/no-unsafe-type-assertion': 'error',
  'typescript/only-throw-error': 'error',
  'typescript/prefer-find': 'error',
  'typescript/prefer-promise-reject-errors': 'error',
  'typescript/prefer-string-starts-ends-with': 'error',
  'typescript/require-await': 'error',
  'typescript/restrict-plus-operands': 'error',
  'typescript/return-await': 'error',
  'typescript/strict-boolean-expressions': [
    'error',
    {allowString: false, allowNumber: false, allowNullableObject: false},
  ],
  'typescript/switch-exhaustiveness-check': [
    'error',
    {
      considerDefaultExhaustiveForUnions: false,
      requireDefaultForNonUnion: true,
    },
  ],
  'typescript/use-unknown-in-catch-callback-variable': 'error',
  'typescript/no-generated-empty-object-type': 'error',
  'typescript/no-unnecessary-qualifier': 'error',
  'typescript/prefer-readonly': 'error',
  'typescript/prefer-regexp-exec': 'error',
  'typescript/prefer-return-this-type': 'error',
  'typescript/related-getter-setter-pairs': 'error',

  'typescript/consistent-type-imports': 'error',
  'no-constructor-return': 'error',
  'no-loop-func': 'error',
  'no-new': 'error',
  'no-new-wrappers': 'error',
  'no-prototype-builtins': 'error',
  'no-self-compare': 'error',
  'no-unmodified-loop-condition': 'error',
  'no-useless-concat': 'error',
  'no-useless-constructor': 'error',
  'no-useless-return': 'error',
  'require-unicode-regexp': 'error',
  'oxc/approx-constant': 'error',
  'oxc/no-this-in-exported-function': 'error',
  'promise/no-callback-in-promise': 'error',
  'promise/valid-params': 'error',
  'typescript/no-extraneous-class': 'error',
  'typescript/no-non-null-asserted-nullish-coalescing': 'error',
  'typescript/no-unnecessary-type-constraint': 'error',
  'typescript/no-unsafe-function-type': 'error',
  'unicorn/consistent-empty-array-spread': 'error',
  'unicorn/consistent-function-scoping': 'error',
  'unicorn/explicit-length-check': 'error',
  'unicorn/no-accessor-recursion': 'error',
  'unicorn/no-array-callback-reference': 'error',
  'unicorn/no-array-fill-with-reference-type': 'error',
  'unicorn/no-array-reverse': 'error',
  'unicorn/no-array-sort': 'error',
  'unicorn/no-confusing-array-with': 'error',
  'unicorn/no-immediate-mutation': 'error',
  'unicorn/no-instanceof-builtins': 'error',
  'unicorn/no-negation-in-equality-check': 'error',
  'unicorn/no-object-as-default-parameter': 'error',
  'unicorn/no-this-assignment': 'error',
  'unicorn/no-unnecessary-array-flat-depth': 'error',
  'unicorn/no-unnecessary-array-splice-count': 'error',
  'unicorn/no-unnecessary-slice-end': 'error',
  'unicorn/no-unreadable-iife': 'error',
  'unicorn/no-useless-error-capture-stack-trace': 'error',
  'unicorn/no-useless-promise-resolve-reject': 'error',
  'unicorn/no-useless-switch-case': 'error',
  'unicorn/prefer-array-flat': 'error',
  'unicorn/prefer-import-meta-properties': 'error',
  'unicorn/prefer-math-trunc': 'error',
  'unicorn/prefer-regexp-test': 'error',
  'unicorn/prefer-string-slice': 'error',
  'unicorn/prefer-type-error': 'error',
  'unicorn/require-module-specifiers': 'error',
  'no-inner-declarations': 'error',
  'sort-vars': 'error',
  'unicorn/escape-case': 'error',
  'unicorn/no-hex-escape': 'error',
  'unicorn/no-static-only-class': 'error',
  'unicorn/prefer-code-point': 'error',
  'unicorn/prefer-native-coercion-functions': 'error',
  'unicorn/prefer-prototype-methods': 'error',
}

const BUN_DOES_IT =
  'Effect coordinates and Bun does the low-level work, so `src/` reaches files, paths and processes through the Bun wrappers in `src/lib`, never through Effect platform services. See ADR-0014.'

const EFFECT_TEST =
  'Tests run on `bun test` through `EffectTest.run` or `EffectTest.runLive` from `src/lib/effect-test.ts`.'

const restrictedImports: Rules['no-restricted-imports'] = [
  'error',
  {
    paths: [
      {name: 'zod', message: 'Use Effect Schema. See ADR-0017.'},
      {
        name: 'node:util',
        importNames: ['parseArgs'],
        message: 'Commands use `effect/cli`. See ADR-0017.',
      },
      {
        name: 'util',
        importNames: ['parseArgs'],
        message: 'Commands use `effect/cli`. See ADR-0017.',
      },
      {
        name: 'effect',
        importNames: ['FileSystem', 'Path'],
        message: BUN_DOES_IT,
      },
      {name: 'effect/FileSystem', message: BUN_DOES_IT},
      {name: 'effect/Path', message: BUN_DOES_IT},
      {name: 'effect/process', message: BUN_DOES_IT},
      {
        name: '@effect/platform-bun',
        importNames: ['BunFileSystem', 'BunPath', 'BunChildProcessSpawner'],
        message: BUN_DOES_IT,
      },
      {name: '@effect/vitest', message: EFFECT_TEST},
      {name: 'vitest', message: EFFECT_TEST},
    ],
    patterns: [
      {group: ['zod/*'], message: 'Use Effect Schema. See ADR-0017.'},
      {
        group: [
          'effect/process/*',
          '@effect/platform-bun/BunFileSystem',
          '@effect/platform-bun/BunPath',
          '@effect/platform-bun/BunChildProcessSpawner',
        ],
        message: BUN_DOES_IT,
      },
      {group: ['@effect/vitest/*', 'vitest/*'], message: EFFECT_TEST},
      {
        group: ['@actions/*'],
        message:
          'A Workflow imports no GitHub Actions toolkit. The GitHub workflow passes flags in. See ADR-0015.',
      },
    ],
  },
]

/**
 * Listed on every `src/` override, because an override that names no plugin
 * cannot turn an `effecttsgo` rule off.
 */
const effectPlugins = [...(strict.plugins ?? [])]

/**
 * A Promise host calls in here: the OpenCode Plugin entry, bun's `test`
 * callbacks, and the helper those callbacks await.
 */
const promiseEdges = [
  'src/opencode-server.ts',
  'src/opencode-server.*.ts',
  'src/**/*.test.ts',
  'src/lib/effect-test.ts',
]

/**
 * Runs inside oxlint, Stryker, a consumer's tooling or a lint test, never in
 * an Effect runtime.
 */
const nonEffect = [
  'src/oxlint.ts',
  'src/oxlint-plugin.ts',
  'src/oxfmt.ts',
  'src/modules/lint-rules/**',
  'src/modules/mutation-testing/effect-names.ts',
  'src/modules/mutation-testing/stryker-child.ts',
  'src/fixtures/lint-project.ts',
]

// oxlint-disable-next-line import/no-default-export
export default defineConfig({
  ...oxlintConfig,

  // `skills/` is published payload, not source this repo runs: a code file
  // inside a skill is an example a consumer project copies, so it answers to
  // that project's rules. `skills/vendor/**` is generated on top of that. The
  // agent directories hold committed symlinks back into `skills/`, so linting
  // them would report the same file twice. `repos/` holds upstream source,
  // vendored as `git subtree` for agents to read, and follows its own rules.
  ignorePatterns: ['.agents', '.claude', '.husky', '/repos', 'skills'],

  settings: {
    operator: {
      applicationRoots: ['src'],
      moduleRoots: ['src/modules'],
      libraryRoots: ['src/lib'],
      callerRoots: ['src/commands', 'src/hooks', 'src/workflows'],
      workflowRoots: ['src/workflows'],
      workflowCallers: [
        'src/cli.ts',
        'src/opencode-server.ts',
        'src/opencode-server.publish-review.ts',
        'src/opencode-server.workflows.ts',
      ],
      toolingRoots: ['tooling', 'src/fixtures'],
      allowedFiles: [
        'src/bin.ts',
        'src/hooks.ts',
        'src/opencode-server.agents.ts',
        'src/opencode-server.policies.ts',
        'src/oxfmt.ts',
        'src/oxlint.ts',
        'src/oxlint-plugin.ts',
      ],
      capabilities: [
        'agent-host',
        'check',
        'edited-paths',
        'formatting',
        'git',
        'github',
        'lint-rules',
        'oxlint',
        'project',
        'shell-commands',
        'structure',
      ],
    },
  },

  // https://oxc.rs/docs/guide/usage/linter/plugins.html#supported-plugins
  // Recommended rules from each plugin are automatically enabled.
  plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'import', 'promise'],
  env: {
    builtin: true,
  },
  options: {typeAware: true},
  categories: {correctness: 'error'},
  overrides: [
    {
      files: ['!src/**'],
      rules: {
        ...Object.fromEntries(typeAwareOutsideSrc.map(rule => [rule, 'off'])),
        'operator/jsdoc-only': 'off',
        'operator/one-sentence-jsdoc': 'off',
      },
    },
    {
      files: ['tooling/**'],
      rules: {
        'operator/jsdoc-only': 'error',
        'operator/one-sentence-jsdoc': 'error',
        // `Schema.TaggedError<X>()(tag, fields)` builds an error class, and the
        // rule reads that factory call as an error thrown without `new`.
        'unicorn/throw-new-error': 'off',
      },
    },
    {
      // The vendor manifest is hand-edited, and each entry carries a comment
      // that says why operator vendors it, which no declaration can hold.
      files: ['tooling/vendor-sources.ts'],
      rules: {
        'operator/jsdoc-only': 'off',
        'operator/one-sentence-jsdoc': 'off',
      },
    },
    {
      files: ['src/**'],
      plugins: effectPlugins,
      rules: {
        ...asErrors(rules),
        ...strict.rules,
        ...effectAdditions,
        ...additions,
        'unicorn/throw-new-error': 'off',
        // Service keys take the spec's `operator/modules/<module>/<Class>` form,
        // which operator's own error-tag rule (#407) checks instead.
        'effecttsgo/deterministic-keys': 'off',
        'no-restricted-imports': restrictedImports,
        'operator/no-ci-env': ['error', {allowFiles: ['src/cli.ts']}],
      },
    },
    {
      files: ['src/**/*.{ts,tsx,mts,cts}'],
      rules: {'operator/no-production-layer-mock': 'error'},
    },
    {
      files: ['src/**/*.{test,spec}.{ts,tsx,mts,cts}', 'src/**/fixtures/**'],
      rules: {'operator/no-production-layer-mock': 'off'},
    },
    {
      // A lint rule test holds the code it lints as strings, so the rules
      // that read strings see its fixtures as violations.
      files: ['src/modules/lint-rules/*.test.ts'],
      rules: {
        'no-template-curly-in-string': 'off',
      },
    },
    {
      files: promiseEdges,
      plugins: effectPlugins,
      rules: {
        'effecttsgo/async-function': 'off',
        'effecttsgo/new-promise': 'off',
        'effecttsgo/global-console': 'off',
        'effecttsgo/global-timers': 'off',
        'typescript/promise-function-async': 'error',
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
      files: nonEffect,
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
        'typescript/promise-function-async': 'error',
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
  rules,
})
