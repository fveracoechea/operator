import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const MOCKS = 'operator(public-collaborator-mocks)'

const MOVIE = {
  'src/modules/movie/main.ts': 'export const Movie = {}\n',
  'src/modules/movie/player/main.ts': 'export const Player = {}\n',
  'src/modules/movie/player/hidden.tsx': 'export const hidden = 1\n',
  'src/modules/movie/selectors/main.ts': 'export const title = 1\n',
  'src/modules/movie/selectors/secret.ts': 'export const secret = 1\n',
  'src/modules/tv/main.ts': 'export const Tv = {}\n',
  'src/modules/tv/private.ts': 'export const secret = 1\n',
}

/** Every way to reach Bun's `mock.module`, each mocking the tested owner. */
const BINDINGS = [
  "import {mock} from 'bun:test'\n;(mock?.module)('./main.ts', () => ({}))\n",
  "import {mock as fake} from 'bun:test'\nfake['module']('./main.ts', () => ({}))\n",
  "import * as Test from 'bun:test'\nTest.mock.module('./main.ts', () => ({}))\n",
  "import * as Test from 'bun:test'\nconst fake = Test['mock']\nconst replace = fake.module\nreplace('./main.ts', () => ({}))\n",
  "import {mock} from 'bun:test'\nconst {module: replace} = mock\nreplace('./main.ts', () => ({}))\n",
  "import {jest as fake} from 'bun:test'\nfake.mock('./main.ts', () => ({}))\n",
  "import {vi} from 'bun:test'\nvi.doMock('./main.ts', () => ({}))\n",
  "import {mock} from 'bun:test'\nconst fake = mock as typeof mock\nfake.module('./main.ts', () => ({}))\n",
  "import {vi} from 'vitest'\nvi.mock('./main.ts', () => ({}))\n",
  "import {jest} from '@jest/globals'\njest.mock('./main.ts', () => ({}))\n",
  "jest.mock('./main.ts', () => ({}))\n",
  "vi.doMock('./main.ts', () => ({}))\n",
]

/** Calls that only look like a module mock. */
const LOOKALIKES = [
  "const mock = {module(path: string) {\n  return path\n}}\nmock.module('./main.ts')\n",
  "import {mock} from 'bun:test'\nexport function run(mock: {module: (path: string) => void}) {\n  mock.module('./main.ts')\n}\n",
  "import {mock, spyOn} from 'bun:test'\nexport const fn = mock(() => 1)\nspyOn({run() {}}, 'run')\n",
  "import {vi} from './main.ts'\nvi.mock('./main.ts')\n",
  "export function run(jest: {mock: (path: string) => void}) {\n  jest.mock('./main.ts')\n}\n",
  "mock.module('./main.ts')\n",
]

/** Each test file, the specifier it mocks, and whether the mock fails. */
const TARGETS: [string, string, boolean][] = [
  ['src/modules/movie/main.test.ts', '../tv/main.ts', false],
  ['src/modules/movie/package.test.ts', 'external-client', false],
  ['src/modules/movie/own.test.ts', './main.ts', true],
  ['src/modules/movie/private.test.ts', '../tv/private.ts', true],
  ['src/modules/movie/child.test.ts', './player/main', true],
  ['src/modules/movie/child-file.test.ts', './player/hidden.tsx', true],
  ['src/modules/movie/player/sibling.test.ts', '../selectors/main', false],
  [
    'src/modules/movie/player/sibling-file.test.ts',
    '../selectors/secret',
    true,
  ],
  ['src/modules/movie/player/parent.test.ts', '../main', true],
  ['root.test.ts', './src/modules/movie/player/main', true],
]

function mockOf(specifier: string) {
  return `import {mock} from 'bun:test'\nmock.module('${specifier}', () => ({}))\n`
}

describe('operator/public-collaborator-mocks, in the default layout', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        ...MOVIE,
        ...Object.fromEntries(
          BINDINGS.map((text, index) => [
            `src/modules/movie/binding-${index}.test.ts`,
            text,
          ])
        ),
        ...Object.fromEntries(
          LOOKALIKES.map((text, index) => [`lookalike-${index}.test.ts`, text])
        ),
        ...Object.fromEntries(
          TARGETS.map(([file, specifier]) => [file, mockOf(specifier)])
        ),
      },
    })
    diagnostics = await lint(project)
  })

  test.each(BINDINGS.map((_, index) => index))(
    'binding %i reaches mock.module and fails on the tested owner',
    index => {
      expect(
        codesFor(
          diagnostics,
          `src/modules/movie/binding-${index}.test.ts`,
          MOCKS
        )
      ).toEqual([MOCKS])
    }
  )

  test.each(LOOKALIKES.map((_, index) => index))(
    'lookalike %i mocks no module and passes',
    index => {
      expect(
        codesFor(diagnostics, `lookalike-${index}.test.ts`, MOCKS)
      ).toEqual([])
    }
  )

  test.each(
    TARGETS.map(([file, specifier, fails]) => ({file, specifier, fails}))
  )('$file mocking $specifier fails: $fails', ({file, fails}) => {
    expect(codesFor(diagnostics, file, MOCKS)).toEqual(fails ? [MOCKS] : [])
  })

  test('the message ends with the topic that explains the fix', async () => {
    expect(
      messagesFor(diagnostics, 'src/modules/movie/own.test.ts', MOCKS).at(0)
    ).toEndWith('See the `deep-modules` skill, topic `module-tests.md`.')
    expect(
      await Bun.file('skills/tooling/deep-modules/module-tests.md').text()
    ).toContain('`operator/public-collaborator-mocks`')
  })

  test('a mock of a file no module owns names the setting that allows it', async () => {
    const project = await consumerProject({
      config: spreadConfig({settings: {operator: {aliases: {'@': 'src'}}}}),
      files: {
        ...MOVIE,
        'src/env.server.ts': 'export const ServerEnv = {}\n',
        'src/modules/movie/env.test.ts': mockOf('@/env.server'),
      },
    })
    const messages = messagesFor(
      await lint(project),
      'src/modules/movie/env.test.ts',
      MOCKS
    )
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('`environmentEntries`')
  })
})

describe('operator/public-collaborator-mocks, with test scopes and environment entries', () => {
  const cases: [string, string, string | undefined][] = [
    ['setup.ts', "mock.module('external', () => ({}))", 'testScopes'],
    [
      'test/own.ts',
      "mock.module('@/modules/movie/main', () => ({}))",
      'public entry',
    ],
    [
      'test/child.ts',
      "mock.module('../src/modules/movie/player/main', () => ({}))",
      'public entry',
    ],
    ['test/tv.ts', "mock.module('@/modules/tv/main', () => ({}))", undefined],
    [
      'test/environment.ts',
      "mock.module('@/environment', () => ({}))",
      undefined,
    ],
    ['computed.test.ts', 'mock.module(String(1), () => ({}))', 'static'],
    ['empty.test.ts', 'mock.module()', 'static'],
    [
      'alias.test.ts',
      "const target = '@/modules/tv/main'\nmock.module(target, () => ({}))",
      undefined,
    ],
    [
      'private.test.ts',
      "mock.module('@/private.ts', () => ({}))",
      'public entry',
    ],
    [
      'excluded.test.ts',
      "mock.module('@/modules/tv/resources/main', () => ({}))",
      'public entry',
    ],
  ]
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {
          operator: {
            testScopes: {test: 'src/modules/movie'},
            environmentEntries: ['src/environment.ts'],
            aliases: {'@': 'src'},
            exclusions: ['src/modules/tv/resources'],
          },
        },
      }),
      files: {
        ...MOVIE,
        'src/environment.ts': "export const mode = 'test'\n",
        'src/private.ts': 'export const hidden = 1\n',
        'src/modules/tv/resources/main.ts': 'export const resource = 1\n',
        ...Object.fromEntries(
          cases.map(([file, text]) => [
            file,
            `import {mock} from 'bun:test'\n${text}\n`,
          ])
        ),
      },
    })
    diagnostics = await lint(project)
  })

  test.each(cases.map(([file, , reason]) => ({file, reason})))(
    '$file fails for: $reason',
    ({file, reason}) => {
      const messages = messagesFor(diagnostics, file, MOCKS)
      if (reason === undefined) expect(messages).toEqual([])
      else {
        expect(messages).toHaveLength(1)
        expect(messages[0]).toContain(reason)
      }
    }
  )
})
