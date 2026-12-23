import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const ENTRY = 'operator(module-entry-imports)'

const MOVIE = {
  'src/modules/movie/main.ts':
    "import {Player} from './player/main'\nexport const Movie = {Player}\n",
  'src/modules/movie/private.ts': 'export const value = 1\n',
  'src/modules/movie/schemas.ts': 'export type Id = string\n',
  'src/modules/movie/errors.ts': 'export class Failed extends Error {}\n',
  'src/modules/movie/$functions.ts': 'export const $play = 1\n',
  'src/modules/movie/player/main.ts': 'export const Player = {}\n',
  'src/modules/movie/player/hidden.tsx': 'export const hidden = 1\n',
  'src/modules/movie/selectors/main.ts': 'export const title = 1\n',
  'src/modules/movie/selectors/secret.ts': 'export const secret = 1\n',
  'src/modules/movie/unfinished/hidden.tsx': 'export const hidden = 1\n',
  'src/modules/movie/assets/logo.svg': '<svg />\n',
}

/** Each importer, the specifier it imports, and whether the import fails. */
const CASES: [string, string, boolean][] = [
  ['src/modules/movie/to-child-entry.ts', './player/main', false],
  ['src/modules/movie/to-own-file.ts', './private', false],
  ['src/modules/movie/to-asset.ts', './assets/logo.svg', false],
  ['src/modules/movie/player/to-own-file.ts', './hidden', false],
  ['src/modules/movie/player/to-sibling-entry.ts', '../selectors/main', false],
  ['src/modules/movie/player/to-parent-schemas.ts', '../schemas', false],
  ['src/modules/movie/player/to-parent-errors.ts', '../errors', false],
  ['src/modules/movie/player/to-parent-entry.ts', '../main', true],
  ['src/modules/movie/player/to-parent-file.ts', '../private', true],
  ['src/modules/movie/player/to-sibling-file.ts', '../selectors/secret', true],
  ['src/modules/movie/to-child-without-entry.ts', './unfinished/hidden', true],
  ['src/modules/tv/to-nested-entry.ts', '../movie/player/main', true],
  ['src/modules/tv/to-schemas.ts', '../movie/schemas', false],
  ['src/modules/tv/to-errors.ts', '../movie/errors', true],
  ['src/modules/tv/to-functions.ts', '../movie/$functions', false],
  ['src/routes/to-entry.tsx', '@/modules/movie/main', false],
  ['src/routes/to-private.tsx', '@/modules/movie/private', true],
  ['src/routes/to-server-file.tsx', '../modules/movie/player/hidden', true],
  ['probe.config.ts', './src/modules/movie/player/main', true],
  ['root.test.ts', './src/modules/movie/main', false],
  ['src/lib/to-private.ts', '../modules/movie/private', false],
]

/** Every form that loads another file, each reaching a private file. */
const FORMS = {
  'src/modules/tv/type-import.ts':
    "import type {value} from '../movie/private'\nexport type Value = typeof value\n",
  'src/modules/tv/re-export.ts': "export {value} from '../movie/private'\n",
  'src/modules/tv/export-all.ts': "export * from '../movie/private'\n",
  'src/modules/tv/dynamic.ts':
    "export const load = import('../movie/private')\n",
  'src/modules/tv/import-type.ts':
    "export type Value = import('../movie/private').Value\n",
  'src/modules/tv/require.ts':
    "export const value = require('../movie/private')\n",
  'src/modules/tv/require-resolve.ts':
    "export const path = require.resolve('../movie/private')\n",
  'src/modules/tv/create-require.ts':
    "import {createRequire} from 'node:module'\nconst load = createRequire(import.meta.url)\nexport const value = load('../movie/private')\n",
  'src/modules/tv/shadowed-require.ts':
    "function require(path: string) {\n  return path\n}\nexport const value = require('../movie/private')\n",
}

describe('operator/module-entry-imports, in the default layout', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        ...MOVIE,
        ...Object.fromEntries(
          CASES.map(([file, specifier]) => [
            file,
            `import '${specifier}'\nexport const probe = 1\n`,
          ])
        ),
        ...FORMS,
      },
    })
    diagnostics = await lint(project)
  })

  test.each(
    CASES.map(([file, specifier, fails]) => ({file, specifier, fails}))
  )('$file importing $specifier fails: $fails', ({file, fails}) => {
    expect(codesFor(diagnostics, file, ENTRY)).toEqual(fails ? [ENTRY] : [])
  })

  test.each(Object.keys(FORMS).filter(file => !file.includes('shadowed')))(
    '%s reaches a private file and fails',
    file => {
      expect(codesFor(diagnostics, file, ENTRY)).toEqual([ENTRY])
    }
  )

  test('a local function named require loads nothing', () => {
    expect(
      codesFor(diagnostics, 'src/modules/tv/shadowed-require.ts', ENTRY)
    ).toEqual([])
  })

  test('the message names the folder and ends with the topic that explains the fix', async () => {
    const [message] = messagesFor(
      diagnostics,
      'src/routes/to-private.tsx',
      ENTRY
    )
    expect(message).toContain('`@/modules/movie/private`')
    expect(message).toEndWith(
      'See the `deep-modules` skill, topic `sub-modules.md`.'
    )
    expect(
      await Bun.file('skills/tooling/deep-modules/sub-modules.md').text()
    ).toContain('`operator/module-entry-imports`')
  })
})

describe('operator/module-entry-imports, in a layout from settings.operator', () => {
  test('aliases, the package name and the entry names cannot bypass privacy', async () => {
    const importers = [
      './web/features/movie/play',
      './web/features/movie/play.tsx',
      '@cinema/features/movie/play',
      '~/features/movie/play',
      '@screen/cinema/features/movie/play',
    ]
    const project = await consumerProject({
      config: spreadConfig({
        settings: {
          operator: {
            projectRoot: 'web',
            moduleRoots: ['features'],
            libraryRoots: ['shared'],
            aliases: {'@cinema': '.', '~/': '.'},
            objectEntries: ['interface.tsx'],
            exclusions: ['features/movie/resources'],
          },
        },
      }),
      files: {
        'web/package.json': '{"name": "@screen/cinema"}\n',
        'web/features/movie/play.tsx': 'export const play = 1\n',
        'web/features/movie/interface.tsx': 'export const Movie = {}\n',
        'web/features/movie/resources/asset.ts': 'export const asset = 1\n',
        ...Object.fromEntries(
          importers.map((specifier, index) => [
            `probe-${index}.ts`,
            `import '${specifier}'\nexport const probe = 1\n`,
          ])
        ),
        'to-interface.ts':
          "import './web/features/movie/interface'\nexport const probe = 1\n",
        'to-resource.ts':
          "import './web/features/movie/resources/asset'\nexport const probe = 1\n",
      },
    })
    const diagnostics = await lint(project)
    for (const index of importers.keys())
      expect(codesFor(diagnostics, `probe-${index}.ts`, ENTRY)).toEqual([ENTRY])
    expect(codesFor(diagnostics, 'to-interface.ts', ENTRY)).toEqual([])
    expect(codesFor(diagnostics, 'to-resource.ts', ENTRY)).toEqual([])
  })

  test('modulesRoot from before the Layout still names the module root', async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {operator: {modulesRoot: 'app/features'}},
      }),
      files: {
        'app/features/billing/rows.ts': 'export const rows = 1\n',
        'app/pages/home.tsx':
          "import '../features/billing/rows'\nexport const probe = 1\n",
      },
    })
    expect(codesFor(await lint(project), 'app/pages/home.tsx', ENTRY)).toEqual([
      ENTRY,
    ])
  })

  test('an unknown key fails the run with the key in the error', async () => {
    const project = await consumerProject({
      config: spreadConfig({settings: {operator: {moduleRoot: 'src/modules'}}}),
      files: {'src/modules/movie/main.ts': 'export const Movie = {}\n'},
    })
    const failure = await lint(project)
      .then(() => 'oxlint ran')
      .catch((error: unknown) => (error instanceof Error ? error.message : ''))
    expect(failure).toMatch(
      /settings\.operator in the oxlint config is invalid(?:.|\n)*moduleRoot/u
    )
  })
})
