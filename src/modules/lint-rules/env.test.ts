import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const RULE = 'operator(env-through-schema)'

describe('operator/env-through-schema', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        rules: {
          'operator/env-through-schema': [
            'error',
            {allowFiles: ['production.server.ts', 'src/env.*.ts']},
          ],
        },
      }),
      files: {
        'src/process.ts': 'export const port = process.env.PORT\n',
        'src/destructure.ts': 'export const {PORT} = process.env\n',
        'src/computed.ts': "export const port = process['env'].PORT\n",
        'src/bun.ts': 'export const port = Bun.env.PORT\n',
        'src/meta.ts': 'export const url = import.meta.env.VITE_API_URL\n',
        'src/flags.ts':
          'export const dev = import.meta.env.DEV\nexport const ssr = import.meta.env.SSR\n',
        'src/mode.ts': 'export const mode = import.meta.env.MODE\n',
        'src/env.server.ts': 'export const raw = process.env\n',
        'production.server.ts': 'export const port = process.env.PORT\n',
        'src/unrelated.ts':
          'const config = {env: 1}\nexport const env = config.env\n',
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    'src/process.ts',
    'src/destructure.ts',
    'src/computed.ts',
    'src/bun.ts',
    'src/meta.ts',
    'src/mode.ts',
  ])('%s reads the raw env and fails', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test('the DEV and SSR flags stay direct', () => {
    expect(codesFor(diagnostics, 'src/flags.ts', RULE)).toEqual([])
  })

  test('a file the project lists may read it', () => {
    expect(codesFor(diagnostics, 'src/env.server.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'production.server.ts', RULE)).toEqual([])
  })

  test('an env key on another object passes', () => {
    expect(codesFor(diagnostics, 'src/unrelated.ts', RULE)).toEqual([])
  })

  test('the message names the object and ends with its pointer', () => {
    const [message] = messagesFor(diagnostics, 'src/bun.ts', RULE)
    expect(message).toContain('`Bun.env`')
    expect(message).toEndWith(
      'See the `deep-modules` skill, topic `server-state.md`.'
    )
  })
})

const CI_RULE = 'operator(no-ci-env)'

describe('operator/no-ci-env', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        rules: {
          'operator/env-through-schema': 'off',
          'operator/no-ci-env': ['error', {allowFiles: ['src/cli.ts']}],
        },
      }),
      files: {
        'src/process.ts': 'export const sha = process.env.GITHUB_SHA\n',
        'src/computed.ts': "export const sha = process.env['GITHUB_SHA']\n",
        'src/bun.ts': 'export const ref = Bun.env.GITHUB_REF\n',
        'src/destructure.ts': 'export const {GITHUB_SHA} = process.env\n',
        'src/renamed.ts': 'export const {GITHUB_REF: ref} = Bun.env\n',
        'src/destructure-home.ts':
          'export const {HOME, ...rest} = process.env\nexport const {GITHUB_SHA} = settings\n',
        'src/config.ts':
          "import {Config} from 'effect'\n\nexport const sha = Config.String('GITHUB_SHA')\n",
        'src/redacted.ts':
          "import {Config} from 'effect'\n\nexport const token = Config.Redacted('GITHUB_TOKEN')\n",
        'src/cli.ts': 'export const sha = process.env.GITHUB_SHA\n',
        'src/home.ts':
          'export const home = process.env.HOME\nexport const token = process.env.APP_GITHUB_TOKEN\nexport const env = process.env\n',
        'src/text.ts': [
          "export const hint = 'GITHUB_SHA names the commit'",
          "export const name = label('GITHUB_SHA')",
          "export const title = i18n.t('GITHUB_SHA')",
          'export const token = settings.values.GITHUB_TOKEN',
          'export const none = Config.String()',
          '',
        ].join('\n'),
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    'src/process.ts',
    'src/computed.ts',
    'src/bun.ts',
    'src/destructure.ts',
    'src/renamed.ts',
    'src/config.ts',
    'src/redacted.ts',
  ])('%s reads a GitHub Actions variable and fails', file => {
    expect(codesFor(diagnostics, file, CI_RULE)).toEqual([CI_RULE])
  })

  test('the CLI target may read one', () => {
    expect(codesFor(diagnostics, 'src/cli.ts', CI_RULE)).toEqual([])
  })

  test('another variable, or the name in plain text, passes', () => {
    expect(codesFor(diagnostics, 'src/home.ts')).toEqual([])
    expect(codesFor(diagnostics, 'src/destructure-home.ts')).toEqual([])
    expect(codesFor(diagnostics, 'src/text.ts')).toEqual([])
  })

  test('the message names the variable and the CLI target', () => {
    const [message] = messagesFor(diagnostics, 'src/config.ts', CI_RULE)
    expect(message).toContain('`GITHUB_SHA`')
    expect(message).toContain('CLI target')
    expect(messagesFor(diagnostics, 'src/bun.ts', CI_RULE).at(0)).toContain(
      '`GITHUB_REF`'
    )
  })
})
