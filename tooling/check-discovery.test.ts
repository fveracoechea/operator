import type {FoundSkill} from './skill-tree.ts'

import {describe, expect, it} from 'bun:test'

import {
  checkDiscovered,
  parseSkillNames,
  publishedNames,
} from './check-discovery.ts'

const E = '\u001b'

/**
 * The shape the CLI really prints, escapes and all.
 *
 * @see tooling/README.md, section `check-discovery.test.ts`
 */
const LISTING = [
  `${E}[1G${E}[J\u25c7  Found 37 skills`,
  `${E}[?25h`,
  '\u2502',
  '\u25c7  Available Skills',
  '\u2502',
  '\u2502    mystique',
  '\u2502',
  '\u2502      Use when building, changing or reviewing UI with @terzo-ai/mystique.',
  '\u2502',
  '\u2502    adr',
  '\u2502',
  '\u2502      Use when recording an architectural decision.',
].join('\n')

describe('parseSkillNames', () => {
  it('reads the names and not the descriptions', () => {
    expect(parseSkillNames(LISTING)).toEqual(['mystique', 'adr'])
  })

  it('strips the cursor codes a CSI class with no `?` would miss', () => {
    expect(parseSkillNames(`${E}[?25l\u2502    adr${E}[?25h`)).toEqual(['adr'])
  })

  it('is empty when the CLI listed nothing', () => {
    expect(parseSkillNames('No skills found')).toEqual([])
  })
})

describe('checkDiscovered', () => {
  it('passes when every published skill is listed once', () => {
    expect(
      checkDiscovered(['adr', 'mystique'], ['adr', 'mystique'])
    ).toBeUndefined()
  })

  it('names the ref, not the lockfile, as what can empty the list', () => {
    const problem = checkDiscovered([], ['adr'])
    expect(problem).toContain('the ref exists on')
    expect(problem).not.toContain('skills-lock.json')
  })

  it('names the skill that went missing, not just a shortfall', () => {
    const problem = checkDiscovered(['adr'], ['adr', 'unslop'])
    expect(problem).toContain('unslop is not listed')
    expect(problem).toContain('3 levels below skills/')
  })

  it('points at the version pin when one is listed twice', () => {
    const problem = checkDiscovered(['adr', 'adr'], ['adr'])
    expect(problem).toContain('listed 2 times')
    expect(problem).toContain('CLI_VERSION')
  })

  it('reports every offender rather than the first', () => {
    const problem = checkDiscovered(['b', 'b'], ['a', 'b'])
    expect(problem).toContain('a is not listed')
    expect(problem).toContain('b was listed 2 times')
  })

  it('ignores a listed skill the tree does not publish', () => {
    expect(checkDiscovered(['adr', 'stray'], ['adr'])).toBeUndefined()
  })
})

describe('publishedNames', () => {
  function skill(fields: Partial<FoundSkill>): FoundSkill {
    return {
      dir: '/repo/skills/adr',
      path: 'adr/SKILL.md',
      dirName: 'adr',
      name: 'adr',
      ...fields,
    }
  }

  it('takes the frontmatter name, which is what the CLI lists', () => {
    expect(publishedNames([skill({dirName: 'adr-2', name: 'adr'})])).toEqual([
      'adr',
    ])
  })

  it('falls back to the directory name when the frontmatter declares none', () => {
    expect(publishedNames([skill({name: undefined})])).toEqual(['adr'])
  })
})
