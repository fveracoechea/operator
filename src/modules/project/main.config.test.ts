import {describe, expect, test} from 'bun:test'
import {Effect, Runtime, Schema} from 'effect'
import {CliError} from 'effect/cli'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Project, ProjectPath, ProjectRoot} from './main.ts'

const Settings = Schema.Struct({
  router: Schema.String.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('CODE_STYLE.md'))
  ),
  maxLines: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(80))),
})

interface ProjectInput {
  readonly files: Readonly<Record<string, string>>
}

const project = Effect.fn('ProjectTest.project')(function* (
  input: ProjectInput
) {
  const {files} = input
  const folder = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${folder}/${path}`, text})
  return ProjectRoot.make(folder)
})

const {layer} = Project

describe('Project.settings', () => {
  test('decodes operator.<key> from package.json, with defaults for what it leaves out', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'package.json': '{"operator": {"codeStyle": {"maxLines": 40}}}',
          },
        })
        const projects = yield* Project
        const settings = yield* projects.settings({
          root,
          key: 'codeStyle',
          schema: Settings,
        })
        expect(settings).toEqual({router: 'CODE_STYLE.md', maxLines: 40})
      }),
    }))

  test('takes every default with no package.json or no key', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const bare = yield* project({files: {}})
        const other = yield* project({
          files: {'package.json': '{"operator": {"structure": {}}}'},
        })
        const projects = yield* Project
        const fromBare = yield* projects.settings({
          root: bare,
          key: 'codeStyle',
          schema: Settings,
        })
        const fromOther = yield* projects.settings({
          root: other,
          key: 'codeStyle',
          schema: Settings,
        })
        const defaults = {router: 'CODE_STYLE.md', maxLines: 80}
        expect(fromBare).toEqual(defaults)
        expect(fromOther).toEqual(defaults)
      }),
    }))

  test('puts each defined flag on top of the file', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'package.json':
              '{"operator": {"codeStyle": {"router": "docs/STYLE.md", "maxLines": 40}}}',
          },
        })
        const projects = yield* Project
        const settings = yield* projects.settings({
          root,
          key: 'codeStyle',
          schema: Settings,
          flags: {maxLines: 10, router: undefined},
        })
        expect(settings).toEqual({router: 'docs/STYLE.md', maxLines: 10})
      }),
    }))

  test('fails with InvalidSettings, exit code 3, naming the key and the bad field', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'package.json': '{"operator": {"codeStyle": {"maxLines": "many"}}}',
          },
        })
        const projects = yield* Project
        const error = yield* projects
          .settings({root, key: 'codeStyle', schema: Settings})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Project.InvalidSettings')
        expect(Runtime.getErrorExitCode(error)).toBe(3)
        expect(CliError.getUserMessage(error)).toBe(error.message)
        expect(error.key).toBe('codeStyle')
        expect(error.message).toStartWith(
          'The operator.codeStyle settings are not valid:'
        )
        expect(error.message).toContain('maxLines')
      }),
    }))

  test('decodes a path setting as a project path, so `./src/` and `src` name one folder', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'package.json':
              '{"operator": {"paths": {"a": "./src/", "b": "docs//x/../style/"}}}',
          },
        })
        const projects = yield* Project
        const settings = yield* projects.settings({
          root,
          key: 'paths',
          schema: Schema.Struct({
            a: ProjectPath,
            b: ProjectPath,
            c: ProjectPath,
          }),
          flags: {c: './app'},
        })
        expect(settings).toEqual({a: 'src', b: 'docs/style', c: 'app'})
      }),
    }))

  test('fails with InvalidSettings when package.json is not JSON', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({files: {'package.json': '{'}})
        const projects = yield* Project
        const error = yield* projects
          .settings({root, key: 'codeStyle', schema: Settings})
          .pipe(Effect.flip)
        expect(error._tag).toBe('Project.InvalidSettings')
      }),
    }))
})

describe('Project.toolConfig', () => {
  test('reads a JSON config as JSONC, and a dot file the same way', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'knip.jsonc': '{\n  // tests\n  "ignore": ["a"],\n}\n',
            '.oxlintrc': '{"rules": {"eqeqeq": "error"}}',
          },
        })
        const projects = yield* Project
        const ignore = yield* projects.toolConfig({
          root,
          file: 'knip.jsonc',
          key: 'ignore',
        })
        const rules = yield* projects.toolConfig({
          root,
          file: '.oxlintrc',
          key: 'rules',
        })
        expect(ignore).toEqual(['a'])
        expect(rules).toEqual({eqeqeq: 'error'})
      }),
    }))

  test('imports a TypeScript config, so a spread of a shared config is seen, and calls a function config', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            'shared.ts':
              'export const shared = {ignorePatterns: [".claude"]}\n',
            'oxfmt.config.ts':
              'import {shared} from "./shared.ts"\nexport default {...shared}\n',
            'knip.ts': 'export default async () => ({ignore: ["b"]})\n',
          },
        })
        const projects = yield* Project
        const spread = yield* projects.toolConfig({
          root,
          file: 'oxfmt.config.ts',
          key: 'ignorePatterns',
        })
        const called = yield* projects.toolConfig({
          root,
          file: 'knip.ts',
          key: 'ignore',
        })
        expect(spread).toEqual(['.claude'])
        expect(called).toEqual(['b'])
      }),
    }))

  test('reads a TypeScript config again after it changes', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {'knip.ts': 'export default {ignore: ["one"]}\n'},
        })
        const projects = yield* Project
        const read = projects.toolConfig({root, file: 'knip.ts', key: 'ignore'})
        const before = yield* read
        yield* Files.writeText({
          path: `${root}/knip.ts`,
          text: 'export default {ignore: ["two"]}\n',
        })
        const after = yield* read
        expect(before).toEqual(['one'])
        expect(after).toEqual(['two'])
      }),
    }))

  test('is undefined for a key the config does not set', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({files: {'knip.json': '[]'}})
        const projects = yield* Project
        const ignore = yield* projects.toolConfig({
          root,
          file: 'knip.json',
          key: 'ignore',
        })
        expect(ignore).toBeUndefined()
      }),
    }))

  test('fails with ConfigUnreadable for a config that does not parse or a file that is missing', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* project({
          files: {
            '.oxlintrc.json': '{',
            'oxlint.config.ts': 'export default {',
          },
        })
        const projects = yield* Project
        const broken = yield* projects
          .toolConfig({root, file: '.oxlintrc.json', key: 'rules'})
          .pipe(Effect.asVoid, Effect.flip)
        const brokenTs = yield* projects
          .toolConfig({root, file: 'oxlint.config.ts', key: 'rules'})
          .pipe(Effect.asVoid, Effect.flip)
        const missing = yield* projects
          .toolConfig({root, file: 'knip.json', key: 'ignore'})
          .pipe(Effect.asVoid, Effect.flip)
        expect(broken._tag).toBe('Project.ConfigUnreadable')
        expect(broken.file).toBe('.oxlintrc.json')
        expect(brokenTs.file).toBe('oxlint.config.ts')
        expect(missing.message).toBe('knip.json does not exist')
      }),
    }))
})
