import type {FindingLine} from '../fixtures/check-command.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {findings, layoutProject, ofRule} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Structure} from '../modules/structure/main.ts'
import {structure} from './structure.ts'

const layer = Layer.mergeAll(Structure.layer, BunServices.layer)

/** Each finding line of `operator structure` on `root`. */
function structureFindings(root: string) {
  return findings({command: structure, argv: ['--project', root]})
}

/** The `file[:line]: rule` heads of one rule's findings. */
function heads(lines: readonly FindingLine[], rule: string) {
  return ofRule({lines, rule}).map(line => line.head)
}

/** The messages of one rule's findings. */
function messages(lines: readonly FindingLine[], rule: string) {
  return ofRule({lines, rule}).map(line => line.message)
}

/**
 * The rules with a finding, each once, so a test sees a check it did not
 * expect.
 */
function rules(lines: readonly FindingLine[]) {
  return new Set(lines.map(line => line.head.split(': ').at(-1)))
}

const TESTED = 'export {}\n'

describe('module-cycle', () => {
  test('two modules that import each other are one finding, naming the import on each edge', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts':
              "import {Show} from '../show/main.ts'\n\nexport const Movie = {Show}\n",
            'src/modules/show/main.ts': TESTED,
            'src/modules/show/make.ts':
              "\n\nimport type {Movie} from '@/modules/movie/main.ts'\n\nexport type Make = typeof Movie\n",
          },
        })
        const found = yield* structureFindings(root)
        expect(rules(found)).toEqual(
          new Set(['missing-entry-test', 'module-cycle', 'module-name'])
        )
        expect(heads(found, 'module-cycle')).toEqual([
          'src/modules/movie/main.ts:1: module-cycle',
        ])
        expect(messages(found, 'module-cycle')).toEqual([
          '`src/modules/movie` and `src/modules/show` import each other: `src/modules/movie/main.ts` imports `../show/main.ts` and `src/modules/show/make.ts` imports `@/modules/movie/main.ts`. Move what they share into one of them, or into a module they all import, so imports point one way. See the deep-modules skill, `module-shape.md`.',
        ])
      }),
    }))

  test('sibling sub-modules in a cycle fail, and three modules in a ring are one finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts': "import './cast/main.ts'\n",
            'src/modules/movie/cast/main.ts':
              "import {crew} from '../crew/main.ts'\n",
            'src/modules/movie/crew/main.ts':
              "import {cast} from '../cast/main.ts'\n",
            'src/modules/a/main.ts': "export * from '../b/main.ts'\n",
            'src/modules/b/main.ts':
              "export const load = () => import('../c/main.ts')\n",
            'src/modules/c/main.ts':
              "const a = require('../a/main.ts')\nexport {a}\n",
          },
        })
        const found = yield* structureFindings(root)
        expect(rules(found)).toEqual(
          new Set(['missing-entry-test', 'module-cycle', 'module-name'])
        )
        expect(heads(found, 'module-cycle')).toEqual([
          'src/modules/a/main.ts:1: module-cycle',
          'src/modules/movie/cast/main.ts:1: module-cycle',
        ])
        const [ring] = messages(found, 'module-cycle')
        expect(ring).toStartWith(
          '`src/modules/a`, `src/modules/b` and `src/modules/c` import each other: '
        )
      }),
    }))

  test('a parent and its sub-module, a one-way import, a test and a string are no cycle', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts':
              "import {cast} from './cast/main.ts'\nimport {Show} from '../show/main.ts'\n",
            'src/modules/movie/errors.ts': TESTED,
            'src/modules/movie/cast/main.ts':
              "import {Failed} from '../errors.ts'\n",
            'src/modules/show/main.ts':
              'export const text = "import {Movie} from \'../movie/main.ts\'"\n',
            'src/modules/show/main.test.ts':
              "import {Movie} from '../movie/main.ts'\n",
          },
        })
        const found = yield* structureFindings(root)
        expect(rules(found)).toEqual(
          new Set(['missing-entry-test', 'module-name'])
        )
        expect(heads(found, 'module-cycle')).toEqual([])
      }),
    }))
})

describe('module-name', () => {
  const GLOSSARY =
    '# Movies\n\n## Language\n\n**Review Target**:\nWhat a review reads.\n\n**Movie**:\nA film.\n\n**Skills**:\nWhat agents load.\n'

  test('a glossary term in kebab case, singular or plural, and a listed capability pass, and a folder that is neither fails', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {capabilities: ['http-client']},
          files: {
            'GLOSSARY.md': GLOSSARY,
            'src/modules/review-target/main.ts': TESTED,
            'src/modules/review-targets/main.ts': TESTED,
            'src/modules/movie/main.ts': TESTED,
            'src/modules/movies/main.ts': TESTED,
            'src/modules/skill/main.ts': TESTED,
            'src/modules/http-client/main.ts': TESTED,
            'src/modules/utils/main.ts': TESTED,
            'src/modules/movie/helpers/main.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(rules(found)).toEqual(
          new Set(['missing-entry-test', 'module-name'])
        )
        expect(heads(found, 'module-name')).toEqual([
          'src/modules/utils: module-name',
        ])
        expect(messages(found, 'module-name')).toEqual([
          '`utils` is neither a glossary term nor a listed capability, and `GLOSSARY.md` has no such term. Name a feature by its glossary term in kebab case, singular or plural, or list a capability under `capabilities` in `settings.operator`. See the deep-modules skill, `domain-driven-design.md`.',
        ])
      }),
    }))

  test("a workspace's own glossary names its modules, and with none only capabilities pass", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {
            applicationRoots: ['apps/hub/src', 'apps/admin/src'],
            moduleRoots: ['apps/hub/src/modules', 'apps/admin/src/modules'],
            capabilities: ['auth'],
          },
          files: {
            'GLOSSARY.md': '**Invoice**:\nA bill.\n',
            'apps/hub/GLOSSARY.md': GLOSSARY,
            'apps/hub/src/modules/movies/main.ts': TESTED,
            'apps/hub/src/modules/invoices/main.ts': TESTED,
            'apps/admin/src/modules/invoice/main.ts': TESTED,
            'apps/admin/src/modules/auth/main.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(rules(found)).toEqual(
          new Set(['missing-entry-test', 'module-name'])
        )
        expect(heads(found, 'module-name')).toEqual([
          'apps/hub/src/modules/invoices: module-name',
        ])
      }),
    }))
})
