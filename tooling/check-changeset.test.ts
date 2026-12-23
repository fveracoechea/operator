import {describe, expect, test} from 'bun:test'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

import {addedChangesets, checkDiff, releasedFiles} from './check-changeset.ts'

const FILES = [
  'cli',
  '!cli/**/*.test.ts',
  '!cli/fake-io.ts',
  'configs',
  '!configs/**/fixtures/**',
  'src/oxlint.ts',
  'skills/tooling/*/SKILL.md',
]

describe('releasedFiles', () => {
  test('a file under a folder that files names is released', () => {
    expect(releasedFiles(['cli/index.ts', 'configs/oxfmt.ts'], FILES)).toEqual([
      'cli/index.ts',
      'configs/oxfmt.ts',
    ])
  })

  test('a file that files names by its path is released', () => {
    expect(releasedFiles(['src/oxlint.ts', 'src/cli.ts'], FILES)).toEqual([
      'src/oxlint.ts',
    ])
  })

  test('a negated test, helper or fixture is not released', () => {
    expect(
      releasedFiles(
        [
          'cli/index.test.ts',
          'cli/commands/mutate/index.round.test.ts',
          'cli/fake-io.ts',
          'configs/fixtures/lint-project.ts',
          'configs/oxlint-plugin/fixtures/a.ts',
        ],
        FILES
      )
    ).toEqual([])
  })

  test('a later entry wins over an earlier negation', () => {
    expect(
      releasedFiles(['cli/a.test.ts'], [...FILES, 'cli/a.test.ts'])
    ).toEqual(['cli/a.test.ts'])
  })

  test('every file under skills/ is released, though files ships only each SKILL.md', () => {
    expect(
      releasedFiles(
        [
          'skills/tooling/bun/SKILL.md',
          'skills/tooling/bun/testing.md',
          'skills/vendor/mattpocock/tdd/SKILL.md',
        ],
        FILES
      )
    ).toEqual([
      'skills/tooling/bun/SKILL.md',
      'skills/tooling/bun/testing.md',
      'skills/vendor/mattpocock/tdd/SKILL.md',
    ])
  })

  test('the manifest, docs, tooling and a folder that only starts with a released name are not released', () => {
    expect(
      releasedFiles(
        [
          'package.json',
          'docs/adr/0011-x.md',
          'tooling/check-changeset.ts',
          'client/index.ts',
          'cli-extra/a.ts',
          'skillset/notes.md',
        ],
        FILES
      )
    ).toEqual([])
  })

  test('an entry written as ./folder/ matches like folder', () => {
    expect(releasedFiles(['opencode/index.ts'], ['./opencode/'])).toEqual([
      'opencode/index.ts',
    ])
  })
})

describe('addedChangesets', () => {
  test('finds a changeset markdown file', () => {
    expect(addedChangesets(['.changeset/lucky-pandas-dance.md'])).toEqual([
      '.changeset/lucky-pandas-dance.md',
    ])
  })

  test('the README is not a changeset', () => {
    expect(addedChangesets(['.changeset/README.md'])).toEqual([])
  })

  test('the config is not a changeset', () => {
    expect(addedChangesets(['.changeset/config.json'])).toEqual([])
  })
})

describe('checkDiff', () => {
  test('a released change with a changeset passes', () => {
    expect(
      checkDiff(['cli/index.ts', '.changeset/lucky-pandas-dance.md'], FILES)
    ).toBeUndefined()
  })

  test('a released change with no changeset fails, and names the files', () => {
    const problem = checkDiff(
      ['skills/tooling/bun/SKILL.md', 'README.md'],
      FILES
    )
    expect(problem).toContain('skills/tooling/bun/SKILL.md')
    expect(problem).not.toContain('README.md')
    expect(problem).toContain('bun run changeset')
  })

  test('a change to an excluded test needs no changeset', () => {
    expect(checkDiff(['cli/index.test.ts'], FILES)).toBeUndefined()
  })

  test('a changeset with no released change is allowed', () => {
    expect(
      checkDiff(['.changeset/lucky-pandas-dance.md'], FILES)
    ).toBeUndefined()
  })

  test('the README inside .changeset/ does not satisfy the check', () => {
    expect(
      checkDiff(['cli/index.ts', '.changeset/README.md'], FILES)
    ).toContain('adds no changeset')
  })
})

const SCRIPT = resolve(import.meta.dir, 'check-changeset.ts')

async function git(root: string, ...args: string[]) {
  await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false ${args}`
    .cwd(root)
    .quiet()
}

/** A repo on `feature`, branched from a `main` that ships `lib` minus its tests. */
async function repo() {
  const root = mkdtempSync(join(tmpdir(), 'operator-check-changeset-'))
  await Bun.write(
    join(root, 'package.json'),
    JSON.stringify({files: ['lib', '!lib/**/*.test.ts']})
  )
  await Bun.write(join(root, 'lib/a.ts'), 'export const a = 1\n')
  await Bun.write(join(root, 'lib/a.test.ts'), '')
  await git(root, 'init', '--quiet', '--initial-branch=main')
  await git(root, 'add', '.')
  await git(root, 'commit', '--quiet', '-m', 'base')
  await git(root, 'switch', '--quiet', '-c', 'feature')
  return root
}

async function checkChangeset(root: string) {
  await git(root, 'add', '.')
  await git(root, 'commit', '--quiet', '-m', 'change')
  const proc = Bun.spawn(['bun', SCRIPT, 'main'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return proc.exited
}

describe('bun run check:changeset, in the repo it runs in', () => {
  test('a released file changed with no changeset fails', async () => {
    const root = await repo()
    await Bun.write(join(root, 'lib/a.ts'), 'export const a = 2\n')
    expect(await checkChangeset(root)).toBe(1)
  })

  test('a released file deleted with no changeset fails', async () => {
    const root = await repo()
    await Bun.$`rm ${join(root, 'lib/a.ts')}`.quiet()
    expect(await checkChangeset(root)).toBe(1)
  })

  test('a released file renamed out of files with no changeset fails', async () => {
    const root = await repo()
    await Bun.$`mv ${join(root, 'lib/a.ts')} ${join(root, 'a.ts')}`.quiet()
    expect(await checkChangeset(root)).toBe(1)
  })

  test('an excluded test changed with no changeset passes', async () => {
    const root = await repo()
    await Bun.write(join(root, 'lib/a.test.ts'), 'export {}\n')
    expect(await checkChangeset(root)).toBe(0)
  })

  test('a deleted changeset does not count as one', async () => {
    const root = await repo()
    await git(root, 'switch', '--quiet', 'main')
    await Bun.write(join(root, '.changeset/old.md'), '---\n---\n')
    await git(root, 'add', '.')
    await git(root, 'commit', '--quiet', '-m', 'pending changeset')
    await git(root, 'switch', '--quiet', '-C', 'feature')
    await Bun.$`rm ${join(root, '.changeset/old.md')}`.quiet()
    await Bun.write(join(root, 'lib/a.ts'), 'export const a = 2\n')
    expect(await checkChangeset(root)).toBe(1)
  })

  test('a released file changed with a changeset passes', async () => {
    const root = await repo()
    await Bun.write(join(root, 'lib/a.ts'), 'export const a = 2\n')
    await Bun.write(join(root, '.changeset/a.md'), '---\n---\n')
    expect(await checkChangeset(root)).toBe(0)
  })
})
