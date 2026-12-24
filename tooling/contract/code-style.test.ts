import {describe, expect, test} from 'bun:test'
import {symlinkSync} from 'node:fs'
import {join} from 'node:path'

import {
  REPO,
  findingCount,
  findingHeads,
  operator,
  project,
} from './operator.ts'

const SKILL = '---\nname: x\ndescription: x\n---\n'

/**
 * A project whose oxlint is the one this checkout installed, so `Enforced by:`
 * sections can be checked.
 */
async function lintedProject(files: Record<string, string>) {
  const root = await project({
    '.oxlintrc.json': JSON.stringify({rules: {eqeqeq: 'error'}}),
    ...files,
  })
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'))
  return root
}

describe('operator code-style', () => {
  test('a clean project prints one line, and exits 0', async () => {
    const root = await project({
      'CODE_STYLE.md': 'Load `/deep-modules`.\n',
      '.claude/skills/deep-modules/SKILL.md': SKILL,
    })
    expect(await operator(['code-style', '--project', root])).toEqual({
      code: 0,
      stdout: expect.stringMatching(/^.+\n$/),
      stderr: '',
    })
  })

  test('a missing router is the router-exists finding', async () => {
    const root = await project({})
    const run = await operator(['code-style'], {cwd: root})
    expect(run.code).toBe(2)
    expect(findingHeads(run.stdout)).toEqual(['CODE_STYLE.md: router-exists'])
    expect(findingCount(run.stdout)).toBe(1)
  })

  test('each other rule id is one finding line, a finding with no line first, then by line, and the run exits 2', async () => {
    const router = [
      '# Style',
      '',
      `Load \`/nope\`. ${'x'.repeat(170)}`,
      '',
      '## Equality (Enforced by: `eqeqeq`)',
      '',
      'One line.',
      'A second line.',
      '',
      '## Console (Enforced by: `no-console`)',
      '',
      ...Array.from({length: 80}, (_, index) => `Line ${index}.`),
    ].join('\n')
    const root = await lintedProject({
      'CODE_STYLE.md': router,
      '.claude/skills/deep-modules/SKILL.md': SKILL,
    })
    const run = await operator(['code-style', '--project', root])
    expect(run.stderr).toBe('')
    expect(run.code).toBe(2)
    const heads = findingHeads(run.stdout)
    expect(heads.toSorted()).toEqual([
      'CODE_STYLE.md: router-line-budget',
      'CODE_STYLE.md: skill-linked',
      'CODE_STYLE.md:10: enforced-by-prose',
      'CODE_STYLE.md:10: enforced-by-rule',
      'CODE_STYLE.md:3: router-line-length',
      'CODE_STYLE.md:3: skill-exists',
      'CODE_STYLE.md:5: enforced-by-prose',
    ])
    const lines = heads.map(head => Number(/:(\d+):/.exec(head)?.[1] ?? 0))
    expect(lines).toEqual([0, 0, 3, 3, 5, 10, 10])
    expect(findingCount(run.stdout)).toBe(7)
  })

  test('the skills lookup knows the operator skills, so an installed one the router never names is a finding', async () => {
    const root = await project({
      'CODE_STYLE.md': '# Style\n',
      '.claude/skills/deep-modules/SKILL.md': SKILL,
      '.agents/skills/unit-testing/SKILL.md': SKILL,
      '.claude/skills/not-from-operator/SKILL.md': SKILL,
    })
    const run = await operator(['code-style', '--project', root])
    expect(run.code).toBe(2)
    expect(run.stdout).toContain('`deep-modules`')
    expect(run.stdout).toContain('`unit-testing`')
    expect(run.stdout).not.toContain('not-from-operator')
    expect(findingHeads(run.stdout)).toEqual([
      'CODE_STYLE.md: skill-linked',
      'CODE_STYLE.md: skill-linked',
    ])
  })

  test('--router, --topics and --ignore win over the package.json settings', async () => {
    const root = await project({
      'package.json': JSON.stringify({
        operator: {codeStyle: {router: 'none.md', topics: 'none', ignore: []}},
      }),
      'docs/STYLE.md': '# Style\n',
      'docs/style/a.md': 'Load `/nope`.\n',
      '.claude/skills/deep-modules/SKILL.md': SKILL,
      '.claude/skills/unit-testing/SKILL.md': SKILL,
    })
    const run = await operator([
      'code-style',
      '--project',
      root,
      '--router',
      'docs/STYLE.md',
      '--topics',
      'docs/style',
      '--ignore',
      'deep-modules, unit-testing',
    ])
    expect(run.code).toBe(2)
    expect(findingHeads(run.stdout)).toEqual([
      'docs/style/a.md:1: skill-exists',
    ])
  })

  test('the operator.codeStyle settings apply when no flag is given', async () => {
    const root = await project({
      'package.json': JSON.stringify({
        operator: {
          codeStyle: {
            router: 'docs/STYLE.md',
            topics: 'docs/style',
            ignore: ['deep-modules'],
            maxLines: 2,
            maxLineLength: 10,
          },
        },
      }),
      'docs/STYLE.md': '# Style\n\nA longer line.\n',
      'docs/style/a.md': 'Load `/nope`.\n',
      '.claude/skills/deep-modules/SKILL.md': SKILL,
    })
    const run = await operator(['code-style', '--project', root])
    expect(run.code).toBe(2)
    expect(findingHeads(run.stdout).toSorted()).toEqual([
      'docs/STYLE.md: router-line-budget',
      'docs/STYLE.md:3: router-line-length',
      'docs/style/a.md:1: skill-exists',
    ])
  })

  test('settings that do not decode exit 3, and print no finding', async () => {
    const root = await project({
      'package.json': JSON.stringify({operator: {codeStyle: {ignore: 'x'}}}),
    })
    const run = await operator(['code-style', '--project', root])
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
    expect(run.stderr).not.toBe('')
  })
})
