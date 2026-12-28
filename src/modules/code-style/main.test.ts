import type {CodeStyleFlags} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Runtime} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Check} from '../check/main.ts'
import {ProjectRoot} from '../project/main.ts'
import {CodeStyle} from './main.ts'

interface CheckInput {
  readonly files: Readonly<Record<string, string>>
  readonly paths?: (root: string) => readonly string[]
  readonly flags?: CodeStyleFlags
}

const SKILL = '---\nname: x\ndescription: x\n---\n'

const checked = Effect.fn('CodeStyleTest.checked')(function* (
  input: CheckInput
) {
  const {files, paths, flags} = input
  const root = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${root}/${path}`, text})
  const codeStyle = yield* CodeStyle
  return yield* codeStyle.check({
    root: ProjectRoot.make(root),
    ...(paths === undefined ? {} : {paths: paths(root)}),
    ...(flags === undefined ? {} : {flags}),
  })
})

async function check(input: CheckInput) {
  return EffectTest.run({layer: CodeStyle.layer, effect: checked(input)})
}

async function found(input: CheckInput) {
  const findings = await check(input)
  return findings.map(({file, line, rule}) =>
    line === undefined ? `${file} ${rule}` : `${file}:${line} ${rule}`
  )
}

function settingsJson(codeStyle: string) {
  return `{"operator": {"codeStyle": ${codeStyle}}}`
}

describe('the report', () => {
  test("matches today's report byte for byte on a fixture", async () => {
    const findings = await check({
      files: {
        '.claude/skills/deep-modules/SKILL.md': SKILL,
        'package.json': settingsJson('{"maxLines": 4, "maxLineLength": 30}'),
        'CODE_STYLE.md':
          '# Style\n\nLoad `/nope` and a long line here.\n\n## Eq (Enforced by: `eqeqeq`)\n\nOne.\nTwo.\n',
        'docs/code-style/b.md': 'Load `/gone`.\n',
        'docs/code-style/a.md': 'Load `/deep-modules`.\n',
      },
    })
    expect(Check.report({check: 'code-style', findings})).toBe(
      [
        'CODE_STYLE.md: router-line-budget: The router has 8 lines, and the budget is 4. Move the detail into a topic file or a skill, and keep a pointer line here.',
        'CODE_STYLE.md: skill-linked: The operator skill `deep-modules` is installed, and the router does not name it. Link it as `/deep-modules` where an agent needs it, or add it to `operator.codeStyle.ignore`.',
        'CODE_STYLE.md:3: router-line-length: This line has 34 characters, and the limit is 30. Break it, or move the detail into a topic file.',
        'CODE_STYLE.md:3: skill-exists: No skill `nope` is installed, in `.claude/skills/nope/SKILL.md` or `.agents/skills/nope/SKILL.md`. Fix the name, or sync the skill.',
        'CODE_STYLE.md:5: enforced-by-rule: Could not read the oxlint config to check `eqeqeq`: no oxlint config, such as oxlint.config.ts, .oxlintrc.json, .oxlintrc.jsonc',
        'CODE_STYLE.md:5: enforced-by-prose: A rule that lint enforces gets one pointer line, and this section has 2. Cut it to one line: the lint message and the skill hold the detail.',
        'docs/code-style/b.md:1: skill-exists: No skill `gone` is installed, in `.claude/skills/gone/SKILL.md` or `.agents/skills/gone/SKILL.md`. Fix the name, or sync the skill.',
        '',
        'code-style: 7 findings.',
        '',
      ].join('\n')
    )
  })
})

describe('the router size', () => {
  test('a router over the line budget fails', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson('{"maxLines": 3}'),
          'CODE_STYLE.md': 'a\nb\nc\nd\n',
        },
      })
    ).toEqual(['CODE_STYLE.md router-line-budget'])
  })

  test('a router line over the limit fails, and names its line', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson('{"maxLineLength": 10}'),
          'CODE_STYLE.md': 'short\nthis line is long\n',
          'docs/code-style/a.md': 'this topic line is long, and that is fine\n',
        },
      })
    ).toEqual(['CODE_STYLE.md:2 router-line-length'])
  })

  test('a missing router fails the full run', async () => {
    expect(await found({files: {}})).toEqual(['CODE_STYLE.md router-exists'])
  })
})

describe('the named skills', () => {
  test('a skill that is not installed fails, in each form of the name', async () => {
    expect(
      await found({
        files: {
          'CODE_STYLE.md': [
            'Load `/nope-one` first.',
            'Read `.agents/skills/nope-two/SKILL.md`.',
            '```sh',
            'run `/nope-in-code`',
            '```',
            'Paths such as src/routes and /api/users are not skills.',
            'Alpha steps `/10` and `/20`, and a bare /tmp, are not skills.',
          ].join('\n'),
        },
      })
    ).toEqual(['CODE_STYLE.md:1 skill-exists', 'CODE_STYLE.md:2 skill-exists'])
  })

  test('a skill in either agent directory counts', async () => {
    expect(
      await check({
        files: {
          'CODE_STYLE.md': 'Load `/tdd` and `/deep-modules`.\n',
          '.claude/skills/tdd/SKILL.md': SKILL,
          '.agents/skills/deep-modules/SKILL.md': SKILL,
        },
      })
    ).toEqual([])
  })

  test('a topic that names a missing skill fails', async () => {
    expect(
      await found({
        files: {
          'CODE_STYLE.md': '# Code style\n',
          'docs/code-style/a.md': 'Load `/nope`.\n',
        },
      })
    ).toEqual(['docs/code-style/a.md:1 skill-exists'])
  })
})

describe('the linked skills', () => {
  test('an installed operator skill the router does not name fails, and one that is not from operator does not', async () => {
    const findings = await check({
      files: {
        'CODE_STYLE.md': '# Code style\n',
        '.claude/skills/react-composition/SKILL.md': SKILL,
        '.claude/skills/not-from-operator/SKILL.md': SKILL,
        'docs/code-style/a.md': 'Load `/react-composition`.\n',
      },
    })
    expect(findings).toEqual([
      {
        file: 'CODE_STYLE.md',
        rule: 'skill-linked',
        message:
          'The operator skill `react-composition` is installed, and the router does not name it. Link it as `/react-composition` where an agent needs it, or add it to `operator.codeStyle.ignore`.',
      },
    ])
  })

  test('a skill on the ignore list passes', async () => {
    expect(
      await check({
        files: {
          'package.json': settingsJson('{"ignore": ["react-composition"]}'),
          'CODE_STYLE.md': '# Code style\n',
          '.claude/skills/react-composition/SKILL.md': SKILL,
        },
      })
    ).toEqual([])
  })
})

describe('the paths an edit touched', () => {
  test('a topic edit reads that topic only, and not the router', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson('{"maxLines": 1}'),
          'CODE_STYLE.md': 'a\nb\n',
          'docs/code-style/a.md': 'Load `/nope`.\n',
          'docs/code-style/b.md': 'Load `/nope`.\n',
        },
        paths: root => [`${root}/docs/code-style/a.md`],
      })
    ).toEqual(['docs/code-style/a.md:1 skill-exists'])
  })

  test('a router edit runs the router checks', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson('{"maxLines": 1}'),
          'CODE_STYLE.md': 'a\nb\n',
        },
        paths: () => ['CODE_STYLE.md'],
      })
    ).toEqual(['CODE_STYLE.md router-line-budget'])
  })

  test('a path that is not the router or a topic is not read, and a missing router is no finding', async () => {
    expect(
      await check({
        files: {
          'README.md': 'Load `/nope`.\n',
          'docs/code-style/notes.txt': 'Load `/nope`.\n',
        },
        paths: () => ['README.md', 'docs/code-style/notes.txt'],
      })
    ).toEqual([])
  })

  test('with a ./ router or topics setting, an edit finds what the whole run finds', async () => {
    const files = {
      'package.json': settingsJson(
        '{"router": "./CODE_STYLE.md", "topics": "./docs/code-style"}'
      ),
      'CODE_STYLE.md': 'Load `/nope`.\n',
      'docs/code-style/a.md': 'Load `/nope`.\n',
    }
    const expected = [
      'CODE_STYLE.md:1 skill-exists',
      'docs/code-style/a.md:1 skill-exists',
    ]
    expect(await found({files})).toEqual(expected)
    expect(
      await found({
        files,
        paths: root => [
          `${root}/CODE_STYLE.md`,
          `${root}/docs/code-style/a.md`,
        ],
      })
    ).toEqual(expected)
  })
})

describe('settings', () => {
  test('the settings move the router and the topics', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson(
            '{"router": "docs/STYLE.md", "topics": "docs/style"}'
          ),
          'docs/STYLE.md': 'Load `/nope`.\n',
          'docs/style/a.md': 'Load `/nope`.\n',
          'CODE_STYLE.md': 'Load `/nope`.\n',
        },
      })
    ).toEqual([
      'docs/STYLE.md:1 skill-exists',
      'docs/style/a.md:1 skill-exists',
    ])
  })

  test('the flags win over the settings', async () => {
    expect(
      await found({
        files: {
          'package.json': settingsJson(
            '{"router": "none.md", "topics": "none", "ignore": []}'
          ),
          'docs/STYLE.md': '# Style\n',
          'docs/style/a.md': 'Load `/nope`.\n',
          '.claude/skills/deep-modules/SKILL.md': SKILL,
        },
        flags: {
          router: 'docs/STYLE.md',
          topics: 'docs/style',
          ignore: ['deep-modules'],
        },
      })
    ).toEqual(['docs/style/a.md:1 skill-exists'])
  })

  test('settings that are not valid fail with InvalidSettings, exit code 3', async () => {
    const error = await EffectTest.run({
      layer: CodeStyle.layer,
      effect: checked({
        files: {'package.json': settingsJson('{"maxLines": "many"}')},
      }).pipe(Effect.flip),
    })
    expect(error._tag).toBe('Project.InvalidSettings')
    expect(Runtime.getErrorExitCode(error)).toBe(3)
    expect(error.message).toStartWith(
      'The operator.codeStyle settings are not valid: '
    )
  })

  test('a line budget that is not a positive whole number is not valid', async () => {
    const error = await EffectTest.run({
      layer: CodeStyle.layer,
      effect: checked({
        files: {'package.json': settingsJson('{"maxLines": 0}')},
      }).pipe(Effect.flip),
    })
    expect(error._tag).toBe('Project.InvalidSettings')
  })
})
