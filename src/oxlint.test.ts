import type {Diagnostic} from './fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {codesFor, consumerProject, lint} from './fixtures/lint-project.ts'
import {PackageRoot} from './lib/package-root.ts'
import {oxlintConfig} from './oxlint.ts'

/** A function whose cyclomatic complexity is exactly `complexity`. */
function withComplexity(name: string, complexity: number) {
  const branches = Array.from(
    {length: complexity - 1},
    (_, index) => `  if (n === ${index}) return ${index}\n`
  )
  return `/** Picks a branch. */\nexport function ${name}(n: number) {\n${branches.join('')}  return -1\n}\n`
}

const SPREAD = `import {defineConfig} from 'oxlint'

import {oxlintConfig} from '@fveracoechea/operator/oxlint'

export default defineConfig(oxlintConfig)
`

/** The block the 3.0.0 changeset gives a Consumer Project to paste. */
const PASTE = `import {defineConfig} from 'oxlint'

import {oxlintConfig} from '@fveracoechea/operator/oxlint'

export default defineConfig({
  ...oxlintConfig,
  rules: {
    ...oxlintConfig.rules,
    complexity: ['error', {max: 14}],
    'func-style': ['error', 'declaration', {allowArrowFunctions: false}],
    'unicorn/no-abusive-eslint-disable': 'error',
  },
})
`

const FILES = {
  'src/at-limit.ts': withComplexity('atLimit', 14),
  'src/over-limit.ts': withComplexity('overLimit', 15),
  'src/arrow-const.ts':
    '/** Doubles a count. */\nexport const double = (n: number) => n * 2\n',
  'src/callback.ts':
    '/** Doubles each count. */\nexport function doubled(ns: number[]) {\n  return ns.map(n => n * 2)\n}\n',
  'src/disable.ts':
    '/* eslint-disable -- generated */\n/** One. */\nexport const a = 1\n',
  'src/disable-block.ts':
    '/* oxlint-disable */\n/** One. */\nexport const a = 1\n',
  'src/disable-line.ts':
    '/** One. */\nexport const a = 1 // oxlint-disable-line\n',
  'src/disable-next-line.ts':
    '// oxlint-disable-next-line\n/** One. */\nexport const a = 1\n',
  'src/line-comment.ts': '// One.\nexport const a = 1\n',
  'src/long-jsdoc.ts': '/** One. Two. */\nexport const a = 1\n',
  'src/partial-layer.ts':
    "import {Context} from 'effect'\nimport {mock} from 'effect/Layer'\n\nclass Reader extends Context.Service<Reader, {read(): number}>()('Reader') {}\nexport const fake = mock(Reader, {})\n",
}

describe('the shared oxlint config, spread by a Consumer Project', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    diagnostics = await lint(
      await consumerProject({config: SPREAD, files: FILES})
    )
  })

  test('turns on no built-in rule', () => {
    for (const file of [
      'src/over-limit.ts',
      'src/arrow-const.ts',
      'src/disable.ts',
    ])
      expect(codesFor(diagnostics, file)).toEqual([])
  })

  test('fails a comment that is not a JSDoc block above a declaration', () => {
    expect(codesFor(diagnostics, 'src/line-comment.ts')).toEqual([
      'operator(jsdoc-only)',
    ])
  })

  test('fails a JSDoc description of two sentences', () => {
    expect(codesFor(diagnostics, 'src/long-jsdoc.ts')).toEqual([
      'operator(one-sentence-jsdoc)',
    ])
  })

  test('allows a partial Layer in a Consumer Project source file', () => {
    expect(codesFor(diagnostics, 'src/partial-layer.ts')).toEqual([])
  })
})

describe('the shared oxlint config', () => {
  test('lists the deep-module rules first', () => {
    expect(Object.keys(oxlintConfig.rules).slice(0, 16)).toEqual([
      'operator/form-options-owner',
      'operator/module-entry-imports',
      'operator/module-interface',
      'operator/lib-imports',
      'operator/public-collaborator-mocks',
      'operator/query-options-owner',
      'operator/synchronous-selectors',
      'operator/provide-at-entry',
      'operator/caller-imports',
      'operator/module-qualified-names',
      'operator/no-client-module-entry',
      'operator/no-inline-object-type',
      'operator/no-parameter-destructuring',
      'operator/no-route-import-in-module',
      'operator/no-server-functions-in-ui',
      'operator/no-service-make',
    ])
  })
})

describe('a Consumer Project that pastes the 3.0.0 block', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    diagnostics = await lint(
      await consumerProject({config: PASTE, files: FILES})
    )
  })

  test('keeps complexity at 14', () => {
    expect(codesFor(diagnostics, 'src/at-limit.ts')).toEqual([])
    expect(codesFor(diagnostics, 'src/over-limit.ts')).toEqual([
      'eslint(complexity)',
    ])
  })

  test('keeps func-style for a named arrow, and passes an inline callback', () => {
    expect(codesFor(diagnostics, 'src/arrow-const.ts')).toEqual([
      'eslint(func-style)',
    ])
    expect(codesFor(diagnostics, 'src/callback.ts')).toEqual([])
  })

  test('keeps the ban on a disable that names no rule', () => {
    expect(codesFor(diagnostics, 'src/disable.ts')).toEqual([
      'unicorn(no-abusive-eslint-disable)',
    ])
  })

  test.each([
    'src/disable-block.ts',
    'src/disable-line.ts',
    'src/disable-next-line.ts',
  ])('keeps that ban for %s', file => {
    expect(codesFor(diagnostics, file)).toContain(
      'unicorn(no-abusive-eslint-disable)'
    )
  })

  test.each(['docs/setup.md', 'docs/upgrading-to-4.md'])(
    '%s gives the same three rules to paste',
    async doc => {
      const pasted = PASTE.split('\n')
        .map(line => line.trim())
        .filter(line => /^(?:complexity|'func-style'|'unicorn\/)/u.test(line))
      const text = await Bun.file(`${PackageRoot.path}/${doc}`).text()
      const lines = new Set(text.split('\n').map(line => line.trim()))
      expect(pasted).toHaveLength(3)
      expect(pasted.filter(line => !lines.has(line))).toEqual([])
    }
  )
})
