import {expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const LIB = 'operator(lib-imports)'

test('operator/lib-imports keeps library code to the library and packages', async () => {
  const project = await consumerProject({
    config: spreadConfig(),
    files: {
      'src/modules/movie/main.ts': 'export const Movie = {}\n',
      'src/routes/home.tsx': 'export const Home = 1\n',
      'tooling/build.ts': 'export const build = 1\n',
      'src/lib/files.ts': 'export const Files = {}\n',
      'src/lib/to-module.ts':
        "import {Movie} from '../modules/movie/main'\nexport const probe = Movie\n",
      'src/lib/to-module-type.ts':
        "import type {Movie} from '@/modules/movie/main'\nexport type Probe = typeof Movie\n",
      'src/lib/to-route.ts':
        "export {Home} from '../routes/home'\nexport const probe = 1\n",
      'src/lib/to-tooling.ts':
        "import '../../tooling/build'\nexport const probe = 1\n",
      'src/lib/to-library.ts':
        "import {Files} from './files'\nexport const probe = Files\n",
      'src/lib/to-package.ts':
        "import {Effect} from 'effect'\nexport const probe = Effect\n",
      'src/modules/movie/to-library.ts':
        "import {Files} from '../../lib/files'\nexport const probe = Files\n",
    },
  })
  const diagnostics = await lint(project)
  for (const file of [
    'src/lib/to-module.ts',
    'src/lib/to-module-type.ts',
    'src/lib/to-route.ts',
    'src/lib/to-tooling.ts',
  ])
    expect(codesFor(diagnostics, file, LIB)).toEqual([LIB])
  for (const file of [
    'src/lib/to-library.ts',
    'src/lib/to-package.ts',
    'src/modules/movie/to-library.ts',
  ])
    expect(codesFor(diagnostics, file, LIB)).toEqual([])
  expect(messagesFor(diagnostics, 'src/lib/to-module.ts', LIB).at(0)).toEndWith(
    'See the `deep-modules` skill, topic `module-shape.md`.'
  )
  expect(
    await Bun.file('skills/tooling/deep-modules/module-shape.md').text()
  ).toContain('`operator/lib-imports`')
})

test('operator/lib-imports leaves a test file and an import of a file with no code alone', async () => {
  const project = await consumerProject({
    config: spreadConfig(),
    files: {
      'package.json': '{"name": "consumer"}\n',
      'src/modules/movie/main.ts': 'export const Movie = {}\n',
      'src/lib/files.test.ts':
        "import {Movie} from '../modules/movie/main'\nexport const probe = Movie\n",
      'src/lib/version.ts':
        "import manifest from '../../package.json'\nexport const Version = {name: manifest.name}\n",
      'src/lib/to-module.ts':
        "import {Movie} from '../modules/movie/main'\nexport const probe = Movie\n",
    },
  })
  const diagnostics = await lint(project)
  expect(codesFor(diagnostics, 'src/lib/files.test.ts', LIB)).toEqual([])
  expect(codesFor(diagnostics, 'src/lib/version.ts', LIB)).toEqual([])
  expect(codesFor(diagnostics, 'src/lib/to-module.ts', LIB)).toEqual([LIB])
})
