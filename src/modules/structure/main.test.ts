import type {Finding} from '../check/main.ts'
import type {StructureFlags} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Runtime} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Check} from '../check/main.ts'
import {ProjectRoot} from '../project/main.ts'
import {Structure} from './main.ts'

interface CheckInput {
  readonly files: Readonly<Record<string, string>>
  readonly paths?: (root: string) => readonly string[]
  readonly flags?: StructureFlags
}

const project = Effect.fn('StructureTest.project')(function* (
  files: Readonly<Record<string, string>>
) {
  const folder = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${folder}/${path}`, text})
  return folder
})

const checked = Effect.fn('StructureTest.checked')(function* (
  input: CheckInput
) {
  const {files, paths, flags} = input
  const root = yield* project(files)
  const structure = yield* Structure
  return yield* structure.check({
    root: ProjectRoot.make(root),
    ...(paths === undefined ? {} : {paths: paths(root)}),
    ...(flags === undefined ? {} : {flags}),
  })
})

async function check(input: CheckInput) {
  return EffectTest.run({layer: Structure.layer, effect: checked(input)})
}

async function rules(input: CheckInput) {
  const findings = await check(input)
  return findings.map(({file, line, rule}) =>
    line === undefined ? `${file} ${rule}` : `${file}:${line} ${rule}`
  )
}

async function failure(input: CheckInput) {
  return EffectTest.run({
    layer: Structure.layer,
    effect: checked(input).pipe(Effect.flip),
  })
}

const BESIDE_UNIT =
  'No unit sits beside this test. Name it `<unit>.test.ts` beside `<unit>.ts`, or `<unit>.<variant>.test.ts` for a second suite of one unit. A suite with no single unit, such as a route-level suite, goes in `operator.structure.exempt`.'

describe('the report', () => {
  test("matches today's report byte for byte on a fixture", async () => {
    const findings = await check({
      files: {
        'package.json': '{"scripts":{"test":"bun test src ."}}',
        'knip.json': '{}',
        'src/a.ts': '',
        'src/a.test.ts': '',
        'src/b/a.test.ts': '',
        'src/b/B.test.ts': '',
        'src/lib/tests/b.test.ts': '',
        'src/styles.css': '.card {\n}\n\n/* ok */\n.x {}\n.y, .z {\n}\n',
      },
    })
    expect(Check.report({check: 'structure', findings})).toBe(
      [
        "knip.json: tool-excludes-claude: knip walks `.claude/`, which holds synced skills and worktree copies, not this project's code. Add `'.claude/**'` to its `ignore`.",
        'package.json: test-script-no-roots: `bun test` runs a file that matches any path filter, so the roots `src`, `.` here stop `bun run test <file>` from narrowing to one file. Drop them: `bun test` finds every test file on its own.',
        'src/a.test.ts: test-outside-source-root: A test never sits in `src/` itself. Move it beside the unit it covers, and a shared harness into a folder of its own, such as `src/test/`.',
        `src/b/a.test.ts: test-beside-unit: ${BESIDE_UNIT}`,
        `src/b/B.test.ts: test-beside-unit: ${BESIDE_UNIT}`,
        `src/lib/tests/b.test.ts: test-beside-unit: ${BESIDE_UNIT}`,
        'src/styles.css:1: stylesheet-class-reason: `.card` is a bare class with no comment right above it. Say in a comment why it cannot be a utility, or make it one with `@utility`.',
        'src/styles.css:6: stylesheet-class-reason: `.y, .z` is a bare class with no comment right above it. Say in a comment why it cannot be a utility, or make it one with `@utility`.',
        '',
        'structure: 8 findings.',
        '',
      ].join('\n')
    )
  })
})

describe('test placement', () => {
  test('a test beside its unit passes, in each naming form', async () => {
    const findings = await check({
      files: {
        'src/router.tsx': '',
        'src/router.test.tsx': '',
        'src/modules/chat/main.ts': '',
        'src/modules/chat/main.dev-server.test.ts': '',
        'src/modules/chat/main.server.ts': '',
        'src/modules/chat/main.server.test.ts': '',
        'src/modules/chat/$functions.ts': '',
        'src/modules/chat/$functions.test.ts': '',
      },
    })
    expect(findings.filter(item => item.rule === 'test-beside-unit')).toEqual(
      []
    )
  })

  test('a test with no unit beside it fails', async () => {
    expect(
      await check({
        files: {'src/lib/format.ts': '', 'src/lib/tests/format.test.ts': ''},
      })
    ).toEqual([
      {
        file: 'src/lib/tests/format.test.ts',
        rule: 'test-beside-unit',
        message: BESIDE_UNIT,
      },
    ])
  })

  test('an exempt glob passes a suite with no single unit', async () => {
    expect(
      await check({
        files: {
          'package.json':
            '{"operator": {"structure": {"exempt": ["src/routes/**/-*/*.test.tsx"]}}}',
          'src/routes/hub/-hub/route.test.tsx': '',
        },
      })
    ).toEqual([])
  })

  test('a test in the source root fails, even beside its unit', async () => {
    expect(
      await rules({files: {'src/app.ts': '', 'src/app.test.ts': ''}})
    ).toEqual(['src/app.test.ts test-outside-source-root'])
  })

  test('node_modules and dot directories are never walked', async () => {
    expect(
      await check({
        files: {
          'node_modules/pkg/orphan.test.ts': '',
          '.claude/worktrees/x/orphan.test.ts': '',
        },
      })
    ).toEqual([])
  })
})

describe('tool configs', () => {
  test('a config that ignores .claude passes, in each spelling', async () => {
    expect(
      await check({
        files: {
          '.oxlintrc.jsonc':
            '{\n  // comment\n  "ignorePatterns": [".claude/**"],\n}\n',
          '.oxfmtrc.json': '{"ignorePatterns": ["./.claude/"]}',
          'knip.json': '{"ignore": "**/.claude/**"}',
        },
      })
    ).toEqual([])
  })

  test('each tool config that walks .claude fails, TypeScript and package.json included', async () => {
    const findings = await check({
      files: {
        'oxlint.config.ts': "export default {ignorePatterns: ['dist']}\n",
        'oxfmt.config.ts': 'export default {}\n',
        'knip.ts': "export default () => ({ignore: ['.claude/skills/**']})\n",
        'package.json': '{"knip": {"ignore": []}}',
      },
    })
    expect(findings.map(item => [item.file, item.rule])).toEqual([
      ['knip.ts', 'tool-excludes-claude'],
      ['oxfmt.config.ts', 'tool-excludes-claude'],
      ['oxlint.config.ts', 'tool-excludes-claude'],
      ['package.json', 'tool-excludes-claude'],
    ])
    expect(findings.at(2)?.message).toBe(
      "oxlint walks `.claude/`, which holds synced skills and worktree copies, not this project's code. Add `'.claude/**'` to its `ignorePatterns`."
    )
  })

  test('a package.json with no knip field is not a knip config', async () => {
    expect(await check({files: {'package.json': '{"name": "app"}'}})).toEqual(
      []
    )
  })

  test('a config that does not parse is a finding, not a crash', async () => {
    const [finding] = await check({files: {'.oxlintrc.json': '{not json'}})
    expect(finding?.rule).toBe('tool-excludes-claude')
    expect(finding?.message).toStartWith(
      'Could not read this config to check it: '
    )
  })
})

function withTest(script?: string) {
  return {
    files: {
      'package.json':
        script === undefined ? '{}' : `{"scripts": {"test": "${script}"}}`,
    },
  }
}

describe('the test script', () => {
  test.each(['bun test . --isolate', 'TZ=UTC bun test . --isolate'])(
    '`%s` names a root, so it fails and names it',
    async script => {
      const findings = await check(withTest(script))
      expect(findings.map(item => [item.file, item.rule])).toEqual([
        ['package.json', 'test-script-no-roots'],
      ])
      expect(findings[0]?.message).toBe(
        '`bun test` runs a file that matches any path filter, so the root `.` here stops `bun run test <file>` from narrowing to one file. Drop it: `bun test` finds every test file on its own.'
      )
    }
  )

  test('a bun test script with no root passes', async () => {
    expect(await check(withTest('bun test --isolate'))).toEqual([])
  })

  test('no test script passes', async () => {
    expect(await check(withTest())).toEqual([])
  })

  test('a test script that is not bun test passes', async () => {
    expect(await check(withTest('vitest run src'))).toEqual([])
  })
})

describe('the stylesheet', () => {
  test('a bare class with no reason fails, with its line', async () => {
    expect(await check({files: {'src/styles.css': '\n.card {\n}\n'}})).toEqual([
      {
        file: 'src/styles.css',
        line: 2,
        rule: 'stylesheet-class-reason',
        message:
          '`.card` is a bare class with no comment right above it. Say in a comment why it cannot be a utility, or make it one with `@utility`.',
      },
    ])
  })

  test('the project names its stylesheet', async () => {
    const findings = await check({
      files: {
        'package.json':
          '{"operator": {"structure": {"stylesheet": "app/app.css"}}}',
        'app/app.css': '.card {\n}\n',
        'src/styles.css': '.ignored {\n}\n',
      },
    })
    expect(findings.map(item => item.file)).toEqual(['app/app.css'])
  })
})

test('a ./ source root or stylesheet names the same path', async () => {
  const files = {
    'package.json':
      '{"operator": {"structure": {"sourceRoot": "./app", "stylesheet": "./app/app.css"}}}',
    'app/a.ts': '',
    'app/a.test.ts': '',
    'app/app.css': '.card {\n}\n',
  }
  const expected = [
    'app/a.test.ts test-outside-source-root',
    'app/app.css:1 stylesheet-class-reason',
  ]
  expect(await rules({files})).toEqual(expected)
  expect(
    await rules({files, paths: () => ['app/a.test.ts', 'app/app.css']})
  ).toEqual(expected)
})

describe('a check of the paths an edit touched', () => {
  test('only those paths are checked, absolute or relative to the root', async () => {
    const files = {
      'src/lib/a.test.ts': '',
      'src/lib/b.test.ts': '',
      'oxlint.config.ts': 'export default {}\n',
    }
    expect(
      await rules({files, paths: root => [`${root}/src/lib/a.test.ts`]})
    ).toEqual(['src/lib/a.test.ts test-beside-unit'])
    expect(
      await rules({
        files,
        paths: () => ['./src/lib/a.test.ts', 'src/lib/a.test.ts'],
      })
    ).toEqual(['src/lib/a.test.ts test-beside-unit'])
  })

  test('a touched source file that is none of the checked kinds adds nothing', async () => {
    expect(
      await check({
        files: {'src/lib/a.ts': '', 'src/lib/b.test.ts': ''},
        paths: () => ['src/lib/a.ts'],
      })
    ).toEqual([])
  })

  test('skips the paths the whole run never walks', async () => {
    expect(
      await check({
        files: {
          '.claude/worktrees/w/src/lib/tests/a.test.ts': '',
          'node_modules/pkg/tests/a.test.ts': '',
        },
        paths: () => [
          '.claude/worktrees/w/src/lib/tests/a.test.ts',
          'node_modules/pkg/tests/a.test.ts',
        ],
      })
    ).toEqual([])
  })
})

describe('settings', () => {
  test('a flag beats the package.json field, and an undefined flag is no flag', async () => {
    const files = {
      'package.json':
        '{"operator": {"structure": {"sourceRoot": "app", "exempt": ["other/**"]}}}',
      'app/a.ts': '',
      'app/a.test.ts': '',
      'lib/b.ts': '',
      'lib/b.test.ts': '',
      'other/c.test.ts': '',
    }
    expect(await rules({files})).toEqual([
      'app/a.test.ts test-outside-source-root',
    ])
    expect(
      await rules({files, flags: {sourceRoot: 'lib', exempt: undefined}})
    ).toEqual(['lib/b.test.ts test-outside-source-root'])
  })

  test('a bad field fails with InvalidSettings, exit code 3', async () => {
    const error = await failure({
      files: {
        'package.json': '{"operator": {"structure": {"exempt": "x"}}}',
      },
    })
    expect(error._tag).toBe('Project.InvalidSettings')
    expect(Runtime.getErrorExitCode(error)).toBe(3)
    expect(error.message).toStartWith(
      'The operator.structure settings are not valid: '
    )
  })

  test('a package.json that does not parse fails with InvalidSettings', async () => {
    const error = await failure({files: {'package.json': '{not json'}})
    expect(error._tag).toBe('Project.InvalidSettings')
  })
})

describe('a root that is not a folder', () => {
  const missing = Effect.gen(function* () {
    const folder = yield* Files.tempFolder
    yield* Files.writeText({path: `${folder}/a-file`, text: ''})
    return folder
  })

  test('a whole-project check of a missing root fails with ProjectNotFound, exit code 3', async () => {
    const error = await EffectTest.run({
      layer: Structure.layer,
      effect: Effect.gen(function* () {
        const root = ProjectRoot.make(`${yield* missing}/missing`)
        const structure = yield* Structure
        return yield* structure.check({root}).pipe(Effect.flip)
      }),
    })
    expect(error._tag).toBe('Structure.ProjectNotFound')
    expect(Runtime.getErrorExitCode(error)).toBe(3)
    expect(error.message).toEndWith('/missing')
  })

  test('a root that is a file fails the same way', async () => {
    const error = await EffectTest.run({
      layer: Structure.layer,
      effect: Effect.gen(function* () {
        const root = ProjectRoot.make(`${yield* missing}/a-file`)
        const structure = yield* Structure
        return yield* structure.check({root}).pipe(Effect.flip)
      }),
    })
    expect(error.message).toStartWith('The project root is not a folder: ')
  })
})

test('every finding is a Finding, in file order', async () => {
  const findings: readonly Finding[] = await check({
    files: {'src/z/a.test.ts': '', 'knip.json': '{}', 'src/a/b.test.ts': ''},
  })
  expect(findings.map(({file}) => file)).toEqual([
    'knip.json',
    'src/a/b.test.ts',
    'src/z/a.test.ts',
  ])
})
