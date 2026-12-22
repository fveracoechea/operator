import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {consumerProject, spreadConfig} from '../../fixtures/lint-project.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {ProjectRoot} from '../project/main.ts'
import {CodeStyle} from './main.ts'

type OwnConfig = Parameters<typeof spreadConfig>[0]

interface LintedInput {
  readonly router: string
  readonly own?: OwnConfig
  readonly skills?: readonly string[]
}

const SKILL = '---\nname: x\n---\n'

/** The findings for a router in a project with oxlint and the shared config. */
async function check(input: LintedInput) {
  const {router, own = {}, skills = []} = input
  const {dir} = await consumerProject({
    config: spreadConfig(own),
    files: {
      'CODE_STYLE.md': router,
      ...Object.fromEntries(
        skills.map(name => [`.claude/skills/${name}/SKILL.md`, SKILL])
      ),
    },
  })
  return EffectTest.run({
    layer: CodeStyle.layer,
    effect: Effect.gen(function* () {
      const codeStyle = yield* CodeStyle
      return yield* codeStyle.check({root: ProjectRoot.make(dir)})
    }),
  })
}

async function found(input: LintedInput) {
  const findings = await check(input)
  return findings.map(({file, line, rule}) =>
    line === undefined ? `${file} ${rule}` : `${file}:${line} ${rule}`
  )
}

describe('the enforced sections', () => {
  test('a router and topics that follow every rule have no findings', async () => {
    expect(
      await check({
        router:
          '# Code style\n\nLoad `/bun` for Bun code.\n\n## Strict equality (Enforced by: `eqeqeq`)\n\nThe lint message says how.\n',
        own: {rules: {eqeqeq: 'error'}},
        skills: ['bun'],
      })
    ).toEqual([])
  })

  test('a rule that is off, or that no config has, fails', async () => {
    expect(
      await found({
        router: [
          '## Equality (Enforced by: `eqeqeq`)',
          '## Misspelled (Enforced by: eqeqeqq)',
          '## Palette (Enforced by: `operator/no-numbered-palette`)',
          '## Dates (Enforced by: `operator/no-time-zone`)',
          '## Unused (Enforced by: `typescript/no-unused-vars`)',
          '## Any (Enforced by: `@typescript-eslint/no-explicit-any`)',
        ].join('\n'),
        own: {
          rules: {
            eqeqeq: 'off',
            'operator/no-numbered-palette': 'off',
            'typescript/no-explicit-any': 'error',
          },
        },
      })
    ).toEqual([
      'CODE_STYLE.md:1 enforced-by-rule',
      'CODE_STYLE.md:2 enforced-by-rule',
      'CODE_STYLE.md:3 enforced-by-rule',
    ])
  })

  test('a section with more than one line under it fails', async () => {
    expect(
      await found({
        router: [
          '## Equality (Enforced by: `eqeqeq`)',
          '',
          'Use `===`.',
          '',
          'Never use `==`, because it coerces.',
          '## Complexity (Enforced by: `complexity`)',
          'See `/lint-fixing`.',
        ].join('\n'),
        own: {rules: {eqeqeq: 'error', complexity: ['error', {max: 30}]}},
        skills: ['lint-fixing'],
      })
    ).toEqual(['CODE_STYLE.md:1 enforced-by-prose'])
  })

  test('a sub-heading does not end the section, so prose cannot hide under it', async () => {
    expect(
      await found({
        router: [
          '## Equality (Enforced by: `eqeqeq`)',
          'The lint message says how.',
          '### Why',
          'Because `==` coerces.',
          '## Next',
          'Other prose.',
        ].join('\n'),
        own: {rules: {eqeqeq: 'error'}},
      })
    ).toEqual(['CODE_STYLE.md:1 enforced-by-prose'])
  })

  test('an override that turns the rule off fails, at every off level', async () => {
    expect(
      await found({
        router: [
          '## Entry files (Enforced by: `operator/module-entry-imports`)',
          '## Equality (Enforced by: `eqeqeq`)',
          '## Dates (Enforced by: `operator/no-time-zone`)',
          '## Alpha (Enforced by: `operator/alpha-steps`)',
        ].join('\n'),
        own: {
          rules: {eqeqeq: 'error'},
          overrides: [
            {files: ['a/**'], rules: {'operator/module-entry-imports': 'off'}},
            {files: ['b/**'], rules: {eqeqeq: 0}},
            {files: ['c/**'], rules: {'operator/no-time-zone': 'allow'}},
            {files: ['d/**'], rules: {'operator/alpha-steps': ['off']}},
          ],
        },
      })
    ).toEqual([
      'CODE_STYLE.md:1 enforced-by-rule',
      'CODE_STYLE.md:2 enforced-by-rule',
      'CODE_STYLE.md:3 enforced-by-rule',
      'CODE_STYLE.md:4 enforced-by-rule',
    ])
  })

  test('the message names the files of every override that turns the rule off', async () => {
    const [finding] = await check({
      router: '## Entry files (Enforced by: `operator/module-entry-imports`)\n',
      own: {
        overrides: [
          {
            files: ['src/modules/chat/**', 'src/legacy/**'],
            rules: {'operator/module-entry-imports': 'off'},
          },
          {files: ['**/*.test.ts'], rules: {'max-lines': 'off'}},
          {
            files: ['**/*.test.ts'],
            rules: {'operator/module-entry-imports': 'off'},
          },
        ],
      },
    })
    expect(finding?.message).toContain(
      'off for `src/modules/chat/**`, `src/legacy/**`, `**/*.test.ts`.'
    )
  })

  test('an override fails whether it names a TypeScript rule with or without its prefix', async () => {
    expect(
      await found({
        router: [
          '## Unused (Enforced by: `no-unused-vars`)',
          '## Empty (Enforced by: `typescript/no-empty-function`)',
        ].join('\n'),
        own: {
          rules: {
            'no-unused-vars': 'error',
            'typescript/no-empty-function': 'error',
          },
          overrides: [
            {files: ['a/**'], rules: {'typescript/no-unused-vars': 'off'}},
            {files: ['b/**'], rules: {'no-empty-function': 'off'}},
          ],
        },
      })
    ).toEqual([
      'CODE_STYLE.md:1 enforced-by-rule',
      'CODE_STYLE.md:2 enforced-by-rule',
    ])
  })

  test('an override in an extended config that turns the rule off fails', async () => {
    const findings = await check({
      router: '## Dates (Enforced by: `operator/no-time-zone`)\n',
      own: {
        extends: [
          {
            overrides: [
              {
                files: ['src/legacy/**'],
                rules: {'operator/no-time-zone': 'off'},
              },
            ],
          },
        ],
      },
    })
    expect(findings.map(item => item.rule)).toEqual(['enforced-by-rule'])
    expect(findings[0]?.message).toContain('`src/legacy/**`')
  })

  test('the top level of an extended config cannot turn off a rule that the project turns on', async () => {
    expect(
      await check({
        router: '## Dates (Enforced by: `operator/no-time-zone`)\n',
        own: {extends: [{rules: {'operator/no-time-zone': 'off'}}]},
      })
    ).toEqual([])
  })

  test('an override that keeps the rule on, or turns another rule off, passes', async () => {
    expect(
      await check({
        router: '## Dates (Enforced by: `operator/no-time-zone`)\n',
        own: {
          overrides: [
            {
              files: ['src/lib/date.ts'],
              rules: {
                'operator/no-time-zone': ['error', {allowFiles: ['x.ts']}],
              },
            },
            {files: ['**/*.test.*'], rules: {'max-lines': 'off'}},
          ],
        },
      })
    ).toEqual([])
  })
})
