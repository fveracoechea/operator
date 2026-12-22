import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'
import {PackageRoot} from '../../lib/package-root.ts'

const JSDOC_ONLY = 'operator(jsdoc-only)'
const ONE_SENTENCE = 'operator(one-sentence-jsdoc)'

const SKILL = readFileSync(
  join(PackageRoot.path, 'skills/tooling/no-comments/SKILL.md'),
  'utf8'
)

const VALID: Record<string, string> = {
  'function.ts':
    '/** Doubles a count. */\nexport function double(n: number) {\n  return n * 2\n}\n',
  'constant.ts': '/** The retry limit. */\nexport const LIMIT = 3\n',
  'class.ts': '/** A counter. */\nexport class Counter {\n  n = 0\n}\n',
  'type.ts': '/** A count. */\nexport type Count = number\n',
  'interface.ts': '/** A point. */\nexport interface Point {\n  x: number\n}\n',
  'not-exported.ts': '/** The limit. */\nconst LIMIT = 3\nexport {LIMIT}\n',
  'default.ts':
    '/** Doubles a count. */\nexport default function double(n: number) {\n  return n * 2\n}\n',
  'jsdoc-then-directive.ts':
    '/** The plugin. */\n// oxlint-disable-next-line no-console -- the CLI prints\nexport const log = console.log\n',
  'disable-in-body.ts':
    'export function f() {\n  // oxlint-disable-next-line no-console -- the CLI prints\n  console.log(1)\n}\n',
  'disable-block.ts':
    '/* oxlint-disable no-console -- a CLI entry */\nconsole.log(1)\n',
  'enable.ts': '// oxlint-enable no-console\nexport const a = 1\n',
  'eslint-disable.ts':
    'export function f() {\n  // eslint-disable-next-line no-console -- the CLI prints\n  console.log(1)\n}\n',
  'ts-expect-error.ts':
    'export function f(n: number) {\n  // @ts-expect-error the test passes a string\n  return n.toFixed("x")\n}\n',
  'stryker.ts':
    'export function f(n: number) {\n  // Stryker disable next-line all: a log line\n  console.info(n)\n  // Stryker restore all\n  return n\n}\n',
  'prettier-ignore.ts':
    'export function f() {\n  // prettier-ignore\n  const grid = [1,0,\n    0,1]\n  return grid\n}\n',
  'vitest-environment.ts':
    '/** @vitest-environment jsdom */\nexport const a = 1\n',
  'vitest-line.ts': '// @vitest-environment jsdom\nexport const a = 1\n',
  'triple-slash.ts':
    '/// <reference types="vite/client" />\nexport const a = 1\n',
  'legal-bang.ts': '/*! (c) Terzo, MIT */\nexport const a = 1\n',
  'legal-license.ts':
    'export function f() {\n  /* @license MIT */\n  return 1\n}\n',
  'legal-jsdoc-license.ts':
    'export function f() {\n  /** @license MIT */\n  return 1\n}\n',
  'legal-line-bang.ts': '//! (c) Terzo, MIT\nexport const a = 1\n',
  'jsx-prettier.tsx':
    'export function Row() {\n  return (\n    <p>\n      {/* prettier-ignore */}\n      <b>x</b>\n    </p>\n  )\n}\n',
  'see.ts':
    '/**\n * Reads the clock once.\n * @see docs/adr/0004-x.md\n * @deprecated Use `now` instead.\n * @public\n */\nexport function clock() {\n  return Date.now()\n}\n',
  'knip.ts':
    '/** The limit. @internal */\nexport const LIMIT = 3\n/**\n * The alias.\n * @alias limit\n * @beta\n */\nexport const ALIAS = LIMIT\n',
  'all-caps-jsdoc.ts': '/** URL. */\nexport const URL_BASE = 1\n',
  'vitest-multiline.ts':
    '/**\n * @vitest-environment jsdom\n */\nconsole.log(1)\nexport const a = 1\n',
  'license-multiline.ts':
    'export function f() {\n  /**\n   * @license MIT\n   * Copyright Terzo\n   */\n  return 1\n}\n',
  'jsdoc-mentions-run.ts':
    '/** Compares with `===`, never `==`. */\nexport const eq = 1\n',
  'jsdoc-scoped-package.ts':
    '/** Wraps @tanstack/react-query. */\nexport const q = 1\n',
  'jsx-pragma.tsx': '/** @jsxImportSource react */\nexport const a = 1\n',
  'wrapped.ts':
    '/**\n * Reads operator from the copy beside the action, and the project from\n * git objects at the base commit.\n */\nexport const read = 1\n',
  'abbreviation.ts':
    '/** Reads a key, e.g. `a.b`, from the store. */\nexport const key = 1\n',
  'ts-ignore.ts':
    'export function f(n: number) {\n  // @ts-ignore the test passes a string\n  return n.toFixed("x")\n}\n',
  'ts-nocheck.ts': '// @ts-nocheck\nexport const a = 1\n',
  'ts-check.ts': '// @ts-check\nexport const a = 1\n',
  'eslint-enable.ts': '// eslint-enable no-console\nexport const a = 1\n',
  'pure.ts':
    'const one = () => 1\nexport const a = /* #__PURE__ */ one()\nexport const b = /* @__PURE__ */ one()\nexport const c = /*#__PURE__*/ one()\n',
  'no-side-effects.ts':
    '/* #__NO_SIDE_EFFECTS__ */\nexport function one() {\n  return 1\n}\n/* @__NO_SIDE_EFFECTS__ */\nexport function two() {\n  return 2\n}\n',
  'vite-ignore.ts':
    'export function load(name: string) {\n  return import(/* @vite-ignore */ name)\n}\n',
  'webpack-magic.ts':
    'export function load() {\n  return import(/* webpackChunkName: "constant", webpackPrefetch: true */ "./constant.ts")\n}\nexport function skip(name: string) {\n  return import(/* webpackIgnore: true */ name)\n}\n',
  'istanbul.ts':
    'export function f(n: number) {\n  /* istanbul ignore next */\n  if (n < 0) return 0\n  return n\n}\n',
  'v8.ts':
    'export function f(n: number) {\n  /* v8 ignore start */\n  if (n < 0) return 0\n  /* v8 ignore stop */\n  // v8 ignore next\n  return n\n}\n',
  'c8.ts':
    'export function f(n: number) {\n  /* c8 ignore next 2 */\n  if (n < 0) return 0\n  return n\n}\n',
  'jsx-coverage.tsx':
    'export function Row() {\n  return (\n    <p>\n      {/* v8 ignore next */}\n      <b>x</b>\n    </p>\n  )\n}\n',
  'biome-ignore.ts':
    'export function f() {\n  // biome-ignore lint/suspicious/noConsole: the CLI prints\n  console.log(1)\n}\n',
  'blank-before-tags.ts':
    '/**\n * The limit.\n *\n * @see https://github.com/terzo-ai/mystique/issues/1\n */\nexport const LIMIT = 3\n',
}

const JSDOC_ONLY_INVALID: Record<string, string> = {
  'line.ts': '// the limit\nexport const LIMIT = 3\n',
  'block.ts': '/* the limit */\nexport const LIMIT = 3\n',
  'trailing.ts': 'export const LIMIT = 3 // the limit\n',
  'line-in-body.ts':
    'export function f(n: number) {\n  // doubles it\n  return n * 2\n}\n',
  'jsdoc-in-body.ts':
    'export function f(n: number) {\n  /** The double. */\n  const d = n * 2\n  return d\n}\n',
  'class-member.ts':
    '/** A counter. */\nexport class Counter {\n  /** The count. */\n  n = 0\n}\n',
  'object-method.ts':
    '/** The api. */\nexport const api = {\n  /** Reads it. */\n  read() {\n    return 1\n  },\n}\n',
  'jsx.tsx':
    'export function Row() {\n  return (\n    <p>\n      {/* the name */}\n      <b>x</b>\n    </p>\n  )\n}\n',
  'divider.ts': '// ---- Helpers ----\nexport const a = 1\n',
  'jsx-divider.tsx':
    'export function Row() {\n  return (\n    <p>\n      {/* HEADING */}\n      <b>x</b>\n    </p>\n  )\n}\n',
  'jsdoc-divider.ts': '/** ---- Helpers ---- */\nexport const a = 1\n',
  'mentions-vitest.ts':
    '// set the @vitest-environment in each file\nexport const a = 1\n',
  'mentions-coverage.ts':
    '// add an istanbul ignore next above the branch\nexport const a = 1\n',
  'mentions-pure.ts':
    '// the bundler reads #__PURE__ before a call\nexport const a = 1\n',
  'mentions-webpack.ts':
    '// name the chunk with webpackChunkName: "x"\nexport const a = 1\n',
  'todo.ts': 'export function f() {\n  // TODO\n  return 1\n}\n',
  'disable-no-reason.ts':
    'export function f() {\n  // oxlint-disable-next-line no-console\n  console.log(1)\n}\n',
  'jsdoc-on-statement.ts':
    '/** Logs it. */\nconsole.log(1)\nexport const a = 1\n',
  'jsdoc-on-let.ts': '/** The count. */\nexport let count = 0\n',
  'two-jsdocs.ts': '/** One. */\n/** Two. */\nexport const a = 1\n',
}

const ONE_SENTENCE_INVALID: Record<string, string> = {
  'two-sentences.ts':
    '/** Doubles a count. It never throws. */\nexport function double(n: number) {\n  return n * 2\n}\n',
  'blank-line.ts':
    '/**\n * Doubles a count\n *\n * for the chart\n */\nexport const a = 1\n',
  'param.ts':
    '/**\n * Doubles a count.\n * @param n - the count\n */\nexport function double(n: number) {\n  return n * 2\n}\n',
  'remarks.ts':
    '/**\n * Doubles a count.\n * @remarks It never throws. It is fast.\n */\nexport const a = 1\n',
  'returns.ts':
    '/**\n * Doubles a count.\n * @returns the double\n */\nexport function double(n: number) {\n  return n * 2\n}\n',
}

/** Every fixture under `src/`, so each rule's tests read one project. */
function files(cases: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(cases).map(([name, text]) => [`src/${name}`, text])
  )
}

/** The text of a `## section` of the no-comments skill, or undefined. */
function section(name: string) {
  const start = SKILL.indexOf(`\n## ${name}\n`)
  if (start === -1) return undefined
  const end = SKILL.indexOf('\n## ', start + 1)
  return SKILL.slice(start, end === -1 ? undefined : end)
}

describe('operator/jsdoc-only and operator/one-sentence-jsdoc', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        rules: {
          'operator/jsdoc-only': 'error',
          'operator/one-sentence-jsdoc': 'error',
          'func-style': 'off',
          'no-console': 'off',
        },
      }),
      files: files({
        ...VALID,
        ...JSDOC_ONLY_INVALID,
        ...ONE_SENTENCE_INVALID,
      }),
    })
    diagnostics = await lint(project)
  })

  test('a JSDoc block above a top-level declaration, and every tool directive, pass both rules', () => {
    for (const name of Object.keys(VALID)) {
      expect([name, codesFor(diagnostics, `src/${name}`, JSDOC_ONLY)]).toEqual([
        name,
        [],
      ])
      expect([
        name,
        codesFor(diagnostics, `src/${name}`, ONE_SENTENCE),
      ]).toEqual([name, []])
    }
  })

  test('a comment that is not a JSDoc block on a top-level declaration fails jsdoc-only', () => {
    for (const name of Object.keys(JSDOC_ONLY_INVALID))
      expect([
        name,
        codesFor(diagnostics, `src/${name}`, JSDOC_ONLY).length,
      ]).toEqual([name, 1])
  })

  test('a JSDoc with two sentences, a blank line, or a tag outside the allowed ones fails one-sentence-jsdoc', () => {
    for (const name of Object.keys(ONE_SENTENCE_INVALID))
      expect([
        name,
        codesFor(diagnostics, `src/${name}`, ONE_SENTENCE),
      ]).toEqual([name, [ONE_SENTENCE]])
  })

  test('a comment in a function body points at the trap topic, and a divider at the divider topic', () => {
    expect(
      messagesFor(diagnostics, 'src/line-in-body.ts', JSDOC_ONLY)[0]
    ).toEndWith('section `Traps in a function body`.')
    expect(messagesFor(diagnostics, 'src/divider.ts', JSDOC_ONLY)[0]).toEndWith(
      'section `Dividers`.'
    )
    expect(
      messagesFor(diagnostics, 'src/jsx-divider.tsx', JSDOC_ONLY)[0]
    ).toEndWith('section `Dividers`.')
    expect(messagesFor(diagnostics, 'src/todo.ts', JSDOC_ONLY)[0]).toEndWith(
      'section `Traps in a function body`.'
    )
    expect(messagesFor(diagnostics, 'src/line.ts', JSDOC_ONLY)[0]).toEndWith(
      'section `Where a comment goes`.'
    )
    expect(
      messagesFor(diagnostics, 'src/disable-no-reason.ts', JSDOC_ONLY)[0]
    ).toEndWith('section `Directives`.')
    expect(messagesFor(diagnostics, 'src/param.ts', ONE_SENTENCE)[0]).toContain(
      '`@param`'
    )
    expect(
      messagesFor(diagnostics, 'src/remarks.ts', ONE_SENTENCE)[0]
    ).toContain('`@remarks`')
    expect(
      messagesFor(diagnostics, 'src/jsdoc-divider.ts', JSDOC_ONLY)[0]
    ).toEndWith('section `Dividers`.')
  })

  test('every message names a no-comments section, and that section covers its rule', () => {
    const reported = diagnostics.filter(
      d => d.code === JSDOC_ONLY || d.code === ONE_SENTENCE
    )
    expect(reported.length).toBeGreaterThan(0)
    for (const {code, message} of reported) {
      const name = /section `([^`]+)`\.$/u.exec(message)?.[1]
      expect([message, name === undefined]).toEqual([message, false])
      const rule = `operator/${code.slice('operator('.length, -1)}`
      expect([name, section(name ?? '')?.includes(rule)]).toEqual([name, true])
    }
  })

  test('the Directives section names each comment a type checker, a linter, a coverage tool or a bundler reads', () => {
    const directives = section('Directives') ?? ''
    for (const token of [
      '@ts-ignore',
      '@ts-nocheck',
      '@ts-check',
      'oxlint-enable',
      'eslint-enable',
      'biome-ignore',
      'istanbul ignore',
      'v8 ignore',
      'c8 ignore',
      '#__PURE__',
      '#__NO_SIDE_EFFECTS__',
      '@vite-ignore',
      'webpackChunkName',
    ])
      expect([token, directives.includes(`\`${token}`)]).toEqual([token, true])
  })
})
