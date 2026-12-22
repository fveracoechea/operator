import type {FoundSkill} from './skill-tree.ts'
import type {VendorSource} from './vendor-sources.ts'

import {describe, expect, test} from 'bun:test'

import {checkSkillTree, ownershipProblems} from './lint-skills.ts'
import {parseFrontmatterName} from './skill-tree.ts'

function skill(path: string, name?: string): FoundSkill {
  const parts = path.split('/')
  const dirName = parts.at(-2) ?? ''
  return {
    dir: `/repo/skills/${parts.slice(0, -1).join('/')}`,
    path,
    dirName,
    name: name ?? dirName,
  }
}

const source: VendorSource = {
  slug: 'mattpocock',
  repo: 'mattpocock/skills',
  ref: 'v1.2.3',
  skills: ['grilling'],
}

const soundTree = [
  skill('vendor/mattpocock/grilling/SKILL.md'),
  skill('tooling/bun/SKILL.md'),
]

describe('parseFrontmatterName', () => {
  test('reads the name field', () => {
    expect(
      parseFrontmatterName('---\nname: bun\ndescription: x\n---\n# Bun')
    ).toBe('bun')
  })

  test('strips quotes', () => {
    expect(parseFrontmatterName('---\nname: "bun"\n---\n')).toBe('bun')
  })

  test('is undefined without frontmatter', () => {
    expect(parseFrontmatterName('# Bun')).toBeUndefined()
  })
})

describe('checkSkillTree', () => {
  test('passes a sound tree', () => {
    expect(checkSkillTree(soundTree, [source])).toEqual([])
  })

  test('reports two homes for one name, whatever the case', () => {
    const problems = checkSkillTree(
      [...soundTree, skill('tooling/Grilling/SKILL.md', 'Grilling')],
      [source]
    )
    expect(problems.some(problem => problem.includes('grilling'))).toBe(true)
  })

  test('reports a name that does not match its directory', () => {
    const problems = checkSkillTree(
      [skill('tooling/bun/SKILL.md', 'bun-runtime')],
      []
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('bun-runtime')
  })

  test('reports a vendored skill below the depth ceiling', () => {
    const problems = checkSkillTree(
      [skill('vendor/mattpocock/skills/grilling/SKILL.md')],
      []
    )
    expect(problems[0]).toContain('vendor/<slug>/<name>/SKILL.md')
  })

  test('reports a vendored skill that is not in the allowlist', () => {
    const problems = checkSkillTree(
      [...soundTree, skill('vendor/mattpocock/teach/SKILL.md')],
      [source]
    )
    expect(problems.some(problem => problem.includes('teach'))).toBe(true)
  })

  test('reports an allowlisted skill the tree is missing', () => {
    const problems = checkSkillTree([skill('tooling/bun/SKILL.md')], [source])
    expect(problems[0]).toContain('missing')
  })
})

describe('ownershipProblems', () => {
  const architecture = [
    {heading: 'Import deeply', anchor: 'import-deeply', line: 5},
    {
      heading: 'Ship the finished use case',
      anchor: 'ship-the-finished-use-case',
      line: 12,
    },
    {
      heading: 'Declare it (Enforced by: operator/no-module-factory)',
      anchor: 'declare-it-enforced-by-operatorno-module-factory',
      line: 19,
      enforcedBy: 'operator/no-module-factory',
    },
  ]

  test('passes when each reviewed opinion of a read topic has an owner', () => {
    expect(
      ownershipProblems(
        {
          architecture,
          toolchain: [{heading: 'Pin the runtime', anchor: 'pin', line: 5}],
        },
        {
          'review-architecture': [
            {topic: 'architecture', only: ['import-deeply']},
          ],
          'review-correctness': [
            {topic: 'architecture', only: ['ship-the-finished-use-case']},
          ],
        }
      )
    ).toEqual([])
  })

  test('reports an opinion that no reviewer owns, and an anchor that names no opinion', () => {
    expect(
      ownershipProblems(
        {architecture},
        {
          'review-architecture': [
            {
              topic: 'architecture',
              only: ['import-deeply', 'import-shallow'],
            },
          ],
        }
      )
    ).toEqual([
      'review-architecture owns import-shallow in architecture, which names no opinion there.',
      '"Ship the finished use case" in architecture has no reviewer that owns it. Name it on the `engineering-opinions` line of the agent file of a reviewer that reads architecture.',
    ])
  })
})
