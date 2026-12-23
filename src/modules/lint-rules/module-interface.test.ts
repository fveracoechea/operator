import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const INTERFACE = 'operator(module-interface)'

const SERVICE = `import type {MergeBaseInput} from './make.ts'

import {Context, Layer} from 'effect'

import {make} from './make.ts'

export interface GitShape {
  readonly mergeBase: (input: MergeBaseInput) => string
}

export class Git extends Context.Service<Git, GitShape>()('operator/modules/git/Git') {
  static readonly layer = Layer.effect(this, make)
}

export {GitFailed} from './errors.ts'
export type {MergeBaseInput} from './make.ts'
export {Sha} from './schemas.ts'
export {type Shape} from './make.ts'
`

/** Entries that pass, each the `main.ts` of its own module. */
const PASSES = {
  service: SERVICE,
  pair: "import {Context} from 'effect'\nimport * as UI from './ui/main'\nexport class ChatService extends Context.Service<ChatService, {}>()('app/modules/chat/ChatService') {}\nexport const Chat = {UI}\n",
  references:
    "import {play} from './play.ts'\nimport * as selectors from './selectors/main.ts'\nexport type MovieId = string\nexport interface Options {\n  autoplay: boolean\n}\nexport const MOVIE_TIMEOUT = 500\nexport const Defaults = {autoplay: false}\nexport const GENRES = ['drama', 'comedy']\nexport const Movie = ({play, selectors, UI: {Screen: play}} as const) satisfies object\n",
  'negative-numbers':
    'export const Defaults = {offset: -1, limits: [-2, +3, -1n]}\nexport const Movie = {play() {}}\n',
  'opaque-import':
    "import {opaque} from './play.ts'\nexport const UNKNOWN = opaque\nexport const Movie = {opaque}\n",
  'opaque-call':
    "import {factory} from './play.ts'\nexport const COMPUTED = factory()\nexport const Movie = {value: COMPUTED}\n",
  'object-alias': 'const impl = {play() {}}\nexport const Movie = impl\n',
  'data-array':
    "export const Movie = {value: true}\nexport const VALUES = [1, {code: 'a'}]\n",
  'type-of-operation':
    'function play() {}\nexport const Movie = {play}\nexport type Play = typeof play\n',
  'getter-is-opaque':
    'const operations = {get play() {\n  return () => 1\n}}\nexport const UNKNOWN = operations.play\nexport const Movie = {play() {}}\n',
  frozen: 'export const Movie = Object.freeze({play() {}})\n',
  'frozen-alias':
    'const impl = {play() {}}\nexport const Movie = Object.freeze(impl)\n',
  'service-specifier':
    "import {Context} from 'effect'\nclass Git extends Context.Service<Git, {}>()('app/modules/git/Git') {}\nexport {Git}\n",
  'plain-class':
    'export class Actor {}\nexport const Movie = {cast: () => new Actor()}\n',
  'computed-constant':
    "import {opaque} from './play.ts'\nconst SECOND = 1000\nexport const Timeouts = {short: 5 * SECOND, long: opaque * SECOND, label: `${SECOND} ms`}\nexport const Movie = {play() {}}\n",
}

/** Entries that fail, each the `main.ts` of its own module. */
const FAILS = {
  function: 'export function play() {}\nexport const Movie = {play}\n',
  arrow: 'export const play = () => 1\nexport const Movie = {play}\n',
  'function-expression':
    'export const play = function () {}\nexport const Movie = {play}\n',
  alias:
    'function play() {}\nconst alias = play\nexport {alias}\nexport const Movie = {play}\n',
  'member-alias':
    'const operations = {play() {}}\nexport const play = operations.play\nexport const Movie = {play}\n',
  default: 'export default {play() {}}\n',
  'default-specifier':
    'const value = 1\nexport {value as default}\nexport const Movie = {value: true}\n',
  'only-constant': 'export const timeout = 500\n',
  'lower-case': 'export const movie = {play() {}}\n',
  'two-objects':
    'export const Movie = {play() {}}\nexport const Other = {stop() {}}\n',
  'empty-object': 'export const Movie = {}\n',
  'frozen-operation':
    'export const play = Object.freeze(() => 1)\nexport const Movie = {play}\n',
  'two-services':
    "import {Context} from 'effect'\nexport class A extends Context.Service<A, {}>()('a') {}\nexport class B extends Context.Service<B, {}>()('b') {}\n",
  'export-all':
    "export * from './schemas.ts'\nexport const Movie = {play() {}}\n",
  'private-re-export':
    "export {play} from './play.ts'\nexport const Movie = {play() {}}\n",
  'foreign-schemas-re-export':
    "export {Sha} from '../service/schemas.ts'\nexport const Movie = {play() {}}\n",
  'child-re-export':
    "export {Player} from './player/main.ts'\nexport const Movie = {play() {}}\n",
}

/** The files beside each entry, so its imports and re-exports resolve. */
const BESIDE = {
  'play.ts':
    'export const opaque = 1\nexport function factory() {\n  return 1\n}\nexport function play() {}\n',
  'make.ts':
    'export const make = 1\nexport type Shape = string\nexport interface MergeBaseInput {\n  base: string\n}\n',
  'errors.ts': 'export class GitFailed extends Error {}\n',
  'schemas.ts': 'export const Sha = 1\n',
  'player/main.ts': 'export const Player = {}\n',
}

function modules(entries: Record<string, string>) {
  const files: Record<string, string> = {}
  for (const [name, text] of Object.entries(entries)) {
    files[`src/modules/${name}/main.ts`] = text
    for (const [file, beside] of Object.entries(BESIDE))
      files[`src/modules/${name}/${file}`] = beside
  }
  return files
}

describe('operator/module-interface, in the default layout', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        ...modules({...PASSES, ...FAILS}),
        'src/modules/movie/player/main.ts': 'export function play() {}\n',
        'src/modules/movie/schemas.ts': 'export function parse() {}\n',
        'src/modules/movie/$functions.ts': 'export function $play() {}\n',
        'src/modules/movie/play.ts': 'export function play() {}\n',
        'src/lib/main.ts': 'export function play() {}\n',
      },
    })
    diagnostics = await lint(project)
  })

  test.each(Object.keys(PASSES))('the %s entry passes', name => {
    expect(
      codesFor(diagnostics, `src/modules/${name}/main.ts`, INTERFACE)
    ).toEqual([])
  })

  test.each(Object.keys(FAILS))('the %s entry fails', name => {
    expect(
      codesFor(diagnostics, `src/modules/${name}/main.ts`, INTERFACE)
    ).not.toEqual([])
  })

  test.each([
    'src/modules/movie/player/main.ts',
    'src/modules/movie/schemas.ts',
    'src/modules/movie/$functions.ts',
    'src/modules/movie/play.ts',
    'src/lib/main.ts',
  ])('%s is not a module interface and passes', file => {
    expect(codesFor(diagnostics, file, INTERFACE)).toEqual([])
  })

  test('the message ends with the topic that explains the fix', async () => {
    for (const name of ['function', 'two-objects', 'private-re-export'])
      expect(
        messagesFor(diagnostics, `src/modules/${name}/main.ts`, INTERFACE).at(0)
      ).toEndWith('See the `deep-modules` skill, topic `module-shape.md`.')
    expect(
      await Bun.file('skills/tooling/deep-modules/module-shape.md').text()
    ).toContain('`operator/module-interface`')
  })
})

describe('operator/module-interface, in a layout from settings.operator', () => {
  test('it reads the entry names, module roots and exclusions', async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {
          operator: {
            projectRoot: 'web',
            moduleRoots: ['features'],
            libraryRoots: ['utils'],
            objectEntries: ['interface.ts'],
            exclusions: ['features/generated'],
          },
        },
      }),
      files: {
        'web/features/movie/interface.ts': 'export const play = () => 1\n',
        'web/features/movie/internal/interface.ts':
          'export function play() {}\n',
        'web/features/generated/interface.ts': 'export function play() {}\n',
        'web/utils/interface.ts': 'export function play() {}\n',
        'src/modules/movie/main.ts': 'export function play() {}\n',
      },
    })
    const diagnostics = await lint(project)
    expect(
      codesFor(diagnostics, 'web/features/movie/interface.ts', INTERFACE)
    ).not.toEqual([])
    for (const file of [
      'web/features/movie/internal/interface.ts',
      'web/features/generated/interface.ts',
      'web/utils/interface.ts',
      'src/modules/movie/main.ts',
    ])
      expect(codesFor(diagnostics, file, INTERFACE)).toEqual([])
  })
})
