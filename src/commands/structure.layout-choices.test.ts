import type {FindingLine} from '../fixtures/check-command.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Runtime} from 'effect'

import {
  findings,
  layoutProject,
  ofRule,
  project,
  run,
} from '../fixtures/check-command.ts'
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

const TESTED = 'export {}\n'

const OXLINTRC =
  '{"ignorePatterns": [".claude/**"], "settings": {"operator": {}}}'

const START_FILES = {
  'src/router.tsx': TESTED,
  'src/routeTree.gen.ts': TESTED,
  'src/client.tsx': TESTED,
  'src/server.ts': TESTED,
  'src/start.ts': TESTED,
  'src/bin.ts': TESTED,
}

describe('misplaced-file', () => {
  test("the default allowedFiles are TanStack Start's own files", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({layout: {}, files: START_FILES})
        const found = yield* structureFindings(root)
        expect(heads(found, 'misplaced-file')).toEqual([
          'src/bin.ts: misplaced-file',
        ])
      }),
    }))

  test('a project that sets allowedFiles replaces the default list', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {allowedFiles: ['src/bin.ts', 'src/router.tsx']},
          files: START_FILES,
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'misplaced-file')).toEqual([
          'src/client.tsx: misplaced-file',
          'src/routeTree.gen.ts: misplaced-file',
          'src/server.ts: misplaced-file',
          'src/start.ts: misplaced-file',
        ])
      }),
    }))
})

describe('operator.structure.off', () => {
  test('a rule the project lists reports nothing, and the other rules still do', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'package.json':
              '{"operator": {"structure": {"off": ["module-name", "test-beside-unit"]}}}',
            'src/modules/utils/main.ts': TESTED,
            'src/lib/orphan.test.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(found.map(line => line.head)).toEqual([
          'src/modules/utils/main.test.ts: missing-entry-test',
        ])
      }),
    }))

  test('a name that is no rule exits 3', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'package.json':
              '{"operator": {"structure": {"off": ["module-nme"]}}}',
          },
        })
        const error = yield* run({
          command: structure,
          argv: ['--project', root],
        }).pipe(Effect.flip)
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        expect(error.message).toContain('["off"][0]')
      }),
    }))
})

describe('missing-entry-test', () => {
  test('a test in the other extension covers the entry, as main.test.tsx covers main.ts', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts': TESTED,
            'src/modules/movie/main.test.tsx': TESTED,
            'src/modules/show/main.ts': TESTED,
            'src/modules/show/main.server.ts': TESTED,
            'src/modules/show/main.server.test.tsx': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry-test')).toEqual([
          'src/modules/show/main.test.ts: missing-entry-test',
        ])
      }),
    }))
})

describe('missing-entry', () => {
  test('a folder that only groups sub-modules is told it holds sub-modules, not code', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/group/inner/main.ts': TESTED,
            'src/modules/flat/value.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry')).toEqual([
          'src/modules/flat/main.ts: missing-entry',
          'src/modules/group/main.ts: missing-entry',
        ])
        const [flat, group] = messages(found, 'missing-entry')
        expect(flat).toStartWith('This folder holds code and no entry file')
        expect(group).toStartWith(
          'This folder holds sub-modules and no entry file'
        )
      }),
    }))
})

describe('module-cycle', () => {
  test('a lazy import is an edge, so it breaks no cycle', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts':
              "export const show = () => import('../show/main.ts')\n",
            'src/modules/show/main.ts': "import '../movie/main.ts'\n",
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'module-cycle')).toEqual([
          'src/modules/movie/main.ts:1: module-cycle',
        ])
      }),
    }))

  test('a folder import reaches its index file, and a file Bun cannot parse is a finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {exclusions: ['src/modules/broken/assets']},
          files: {
            'src/modules/movie/main.ts': "import '../show'\n",
            'src/modules/show/index.ts': "import '../movie/main.ts'\n",
            'src/modules/broken/main.ts': 'const = ;\n',
            'src/modules/broken/assets/sample.ts': 'const = ;\n',
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'module-cycle')).toEqual([
          'src/modules/broken/main.ts: module-cycle',
          'src/modules/movie/main.ts:1: module-cycle',
        ])
        expect(messages(found, 'module-cycle')[0]).toStartWith(
          'Bun cannot parse this file'
        )
      }),
    }))

  test('modules of two module roots that import each other are one finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {moduleRoots: ['src/modules', 'src/features']},
          files: {
            'src/modules/movie/main.ts':
              "import '../../features/show/main.ts'\n",
            'src/features/show/parts/main.ts':
              "import '../../../modules/movie/main.ts'\n",
            'src/features/show/main.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'module-cycle')).toEqual([
          'src/features/show/parts/main.ts:1: module-cycle',
        ])
        expect(messages(found, 'module-cycle')[0]).toStartWith(
          '`src/features/show` and `src/modules/movie` import each other'
        )
      }),
    }))
})

describe('module-name', () => {
  test('an irregular plural names its term, as people does Person and analyses does Analysis', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'GLOSSARY.md':
              '**Person**:\nA user.\n\n**Analysis**:\nA report.\n\n**Sales Children**:\nA fixture.\n',
            'src/modules/people/main.ts': TESTED,
            'src/modules/analyses/main.ts': TESTED,
            'src/modules/sales-child/main.ts': TESTED,
            'src/modules/persons/main.ts': TESTED,
            'src/modules/peoples/main.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'module-name')).toEqual([
          'src/modules/peoples: module-name',
        ])
      }),
    }))

  test('a glossary above the project root names the modules', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const repo = yield* project({
          'GLOSSARY.md': '**Movie**:\nA film.\n',
          'apps/web/.oxlintrc.json': OXLINTRC,
          'apps/web/src/modules/movie/main.ts': TESTED,
        })
        const found = yield* structureFindings(`${repo}/apps/web`)
        expect(heads(found, 'module-name')).toEqual([])
      }),
    }))

  test('the search for a glossary stops at the repository root', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const repo = yield* project({
          'GLOSSARY.md': '**Movie**:\nA film.\n',
          'apps/own/.git': 'gitdir: elsewhere\n',
          'apps/own/.oxlintrc.json': OXLINTRC,
          'apps/own/src/modules/movie/main.ts': TESTED,
        })
        const found = yield* structureFindings(`${repo}/apps/own`)
        expect(heads(found, 'module-name')).toEqual([
          'src/modules/movie: module-name',
        ])
      }),
    }))
})
