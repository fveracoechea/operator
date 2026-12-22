import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const OWNER = 'operator(query-options-owner)'

const GROUP =
  'export const queryOptions = {list() {}}\nexport const mutationOptions = {save() {}}\n'

/** Entries that pass, each the `main.ts` of its own module. */
const PASSES = {
  file: "import {mutationOptions, queryOptions} from './query-options'\nexport const A = {queryOptions, mutationOptions}\n",
  folder:
    "import {mutationOptions, queryOptions} from './query-options/main'\nexport const B = {queryOptions, mutationOptions}\n",
  namespace:
    "import * as Options from './query-options'\nexport const C = {queryOptions: Options.queryOptions, mutationOptions: Options.mutationOptions}\n",
  alias:
    "import {mutationOptions as writes, queryOptions as reads} from './query-options'\nconst queries = reads\nexport const D = {queryOptions: queries, mutationOptions: writes}\n",
  'one-group':
    "import {queryOptions} from './query-options'\nexport const E = {queryOptions}\n",
  opaque:
    'function build() {\n  return {}\n}\nexport const F = {queryOptions: build(), mutationOptions: build()}\n',
}

/** Entries that fail, each the `main.ts` of its own module. */
const FAILS = {
  inline:
    "import {mutationOptions} from './query-options'\nexport const G = {queryOptions: {list() {}}, mutationOptions}\n",
  split:
    "import {queryOptions} from './query-options'\nimport {mutationOptions} from './mutation-options'\nexport const H = {queryOptions, mutationOptions}\n",
  'sub-module':
    "import {Media} from './media/main'\nexport const I = {queryOptions: Media.queryOptions, mutationOptions: Media.mutationOptions}\n",
  elsewhere:
    "import {mutationOptions, queryOptions} from './reads/options'\nexport const J = {queryOptions, mutationOptions}\n",
  'local-alias':
    "import {mutationOptions} from './query-options'\nconst queryOptions = {list() {}}\nexport const K = {queryOptions, mutationOptions}\n",
}

function modules(entries: Record<string, string>) {
  const files: Record<string, string> = {}
  for (const [name, text] of Object.entries(entries)) {
    files[`src/modules/${name}/main.ts`] = text
    files[`src/modules/${name}/query-options.ts`] = GROUP
    files[`src/modules/${name}/query-options/main.ts`] = GROUP
    files[`src/modules/${name}/mutation-options.ts`] = GROUP
    files[`src/modules/${name}/reads/options.ts`] = GROUP
    files[`src/modules/${name}/media/main.ts`] =
      `${GROUP}export const Media = {queryOptions, mutationOptions}\n`
  }
  return files
}

describe('operator/query-options-owner', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: modules({...PASSES, ...FAILS}),
    })
    diagnostics = await lint(project)
  })

  test.each(Object.keys(PASSES))('the %s entry passes', name => {
    expect(codesFor(diagnostics, `src/modules/${name}/main.ts`, OWNER)).toEqual(
      []
    )
  })

  test.each(Object.keys(FAILS))('the %s entry fails', name => {
    expect(
      codesFor(diagnostics, `src/modules/${name}/main.ts`, OWNER)
    ).not.toEqual([])
  })

  test('the message ends with the topic that explains the fix', async () => {
    expect(
      messagesFor(diagnostics, 'src/modules/split/main.ts', OWNER).at(0)
    ).toEndWith('See the `deep-modules` skill, topic `sub-modules.md`.')
    expect(
      await Bun.file('skills/tooling/deep-modules/sub-modules.md').text()
    ).toContain('`operator/query-options-owner`')
  })
})
