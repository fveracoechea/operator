import type {FindingLine} from '../fixtures/check-command.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Runtime} from 'effect'
import {TestConsole} from 'effect/testing'

import {
  findings,
  layoutProject,
  ofRule,
  project,
  run,
  stdout,
} from '../fixtures/check-command.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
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

describe('missing-entry', () => {
  test('a module or sub-module with code and no entry is one finding, at the entry it needs', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/selectors/value.ts': 'export const id = 1\n',
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry')).toEqual([
          'src/modules/movie/main.ts: missing-entry',
          'src/modules/movie/selectors/main.ts: missing-entry',
        ])
      }),
    }))

  test('an entry, a framework entry, a Schemas-only folder and a test-only folder pass', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts': TESTED,
            'src/modules/movie/make.ts': TESTED,
            'src/modules/server/$functions.ts': TESTED,
            'src/modules/schema/schemas.ts': TESTED,
            'src/modules/movie/fixtures/only.test.ts': TESTED,
            'src/modules/movie/types/model.d.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry')).toEqual([])
      }),
    }))

  test('a folder with Schemas beside private code still needs an entry', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/schemas.ts': TESTED,
            'src/modules/movie/private.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry')).toEqual([
          'src/modules/movie/main.ts: missing-entry',
        ])
      }),
    }))

  test('the Layout names the entries and the folders no check reads', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {
            applicationRoots: ['web'],
            moduleRoots: ['web/features'],
            objectEntries: ['interface.tsx'],
            exclusions: ['web/features/movie/generated'],
          },
          files: {
            'web/features/movie/interface.tsx': TESTED,
            'web/features/movie/interface.test.tsx': TESTED,
            'web/features/movie/generated/client.ts': TESTED,
            'web/features/show/main.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry')).toEqual([
          'web/features/show/interface.tsx: missing-entry',
        ])
      }),
    }))
})

describe('missing-entry-test', () => {
  test('each entry needs its own test beside it, and a server test does not cover main.ts', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts': TESTED,
            'src/modules/movie/main.server.ts': TESTED,
            'src/modules/movie/main.server.test.ts': TESTED,
            'src/modules/movie/selectors/main.tsx': TESTED,
            'src/modules/server/$functions.ts': TESTED,
            'src/modules/schema/schemas.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'missing-entry-test')).toEqual([
          'src/modules/movie/main.test.ts: missing-entry-test',
          'src/modules/movie/selectors/main.test.tsx: missing-entry-test',
          'src/modules/server/$functions.test.ts: missing-entry-test',
        ])
      }),
    }))

  test('a folder may hold both main.ts and main.server.ts, each with a test, and a scenario test counts', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/modules/movie/main.ts': TESTED,
            'src/modules/movie/main.config.test.ts': TESTED,
            'src/modules/movie/main.server.ts': TESTED,
            'src/modules/movie/main.server.test.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(
          found.filter(
            finding =>
              !finding.head.endsWith(': module-name') &&
              finding.head.startsWith('src/modules/movie')
          )
        ).toEqual([])
      }),
    }))
})

describe('misplaced-file', () => {
  test('code outside every module, library, caller, route and tooling root of an application root fails', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {
            callerRoots: ['src/commands'],
            toolingRoots: ['tooling', 'src/fixtures'],
            workflowCallers: ['src/cli.ts'],
            allowedFiles: ['src/plugin.ts'],
          },
          files: {
            'src/modules/flat.ts': TESTED,
            'src/stray.ts': TESTED,
            'src/parts/wrong.tsx': TESTED,
            'src/cli.ts': TESTED,
            'src/plugin.ts': TESTED,
            'src/commands/run.ts': TESTED,
            'src/fixtures/project.ts': TESTED,
            'src/lib/value.ts': TESTED,
            'src/routes/index.tsx': TESTED,
            'src/vite.config.ts': TESTED,
            'src/types.d.ts': TESTED,
            'src/app.test.ts': TESTED,
            'tooling/check.ts': TESTED,
            'scripts/release.ts': TESTED,
            'root.ts': TESTED,
            'repos/upstream/src/stray.ts': TESTED,
          },
        })
        const found = yield* structureFindings(root)
        expect(heads(found, 'misplaced-file')).toEqual([
          'src/modules/flat.ts: misplaced-file',
          'src/parts/wrong.tsx: misplaced-file',
          'src/stray.ts: misplaced-file',
        ])
        const [flat, stray] = messages(found, 'misplaced-file')
        expect(flat).toStartWith('A file directly in a module root')
        expect(stray).toContain('`allowedFiles` under `settings.operator`')
      }),
    }))
})

describe('the Layout', () => {
  test('a project whose oxlint config sets no settings.operator gets none of the Layout checks', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          files: {
            'src/modules/flat.ts': TESTED,
            'src/modules/utils/value.ts': TESTED,
            'src/stray.ts': TESTED,
          },
        })
        yield* run({command: structure, argv: ['--project', root]})
        const text = yield* stdout()
        expect(text).toBe('structure: no findings.\n')
      }),
    }))

  test('a settings.operator that does not decode exits 3, and prints no finding', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {moduleRoot: 'src/modules'},
          files: {'src/modules/flat.ts': TESTED},
        })
        const error = yield* run({
          command: structure,
          argv: ['--project', root],
        }).pipe(Effect.flip)
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        expect(error.message).toStartWith(
          'settings.operator in .oxlintrc.json is not valid: '
        )
        expect(error.message).toContain('moduleRoot')
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([])
      }),
    }))

  test('an oxlint config that does not parse is the tool-excludes-claude finding, and no Layout check runs', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          '.oxlintrc.json': '{"settings": {"operator": {}}',
          'src/stray.ts': TESTED,
        })
        const found = yield* structureFindings(root)
        expect(found.map(line => line.head)).toEqual([
          '.oxlintrc.json: tool-excludes-claude',
        ])
      }),
    }))

  test('each message points at a deep-modules topic that names its rule', async () => {
    const topics = {
      'missing-entry': 'module-shape.md',
      'missing-entry-test': 'module-tests.md',
      'misplaced-file': 'module-shape.md',
      'module-cycle': 'module-shape.md',
      'module-name': 'domain-driven-design.md',
    }
    const found = await EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* layoutProject({
          layout: {},
          files: {
            'src/stray.ts': TESTED,
            'src/modules/a/value.ts': "import '../b/main.ts'\n",
            'src/modules/b/main.ts': "import '../a/value.ts'\n",
          },
        })
        return yield* structureFindings(root)
      }),
    })
    const texts = await Promise.all(
      Object.values(topics).map(async topic =>
        Bun.file(
          `${PackageRoot.path}/skills/tooling/deep-modules/${topic}`
        ).text()
      )
    )
    for (const [index, [rule, topic]] of Object.entries(topics).entries()) {
      const [message] = messages(found, rule)
      expect(message).toEndWith(`See the deep-modules skill, \`${topic}\`.`)
      expect(texts[index]).toContain(`\`${rule}\``)
    }
  })
})
