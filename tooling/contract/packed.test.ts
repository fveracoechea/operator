import {beforeAll, describe, expect, test} from 'bun:test'
import {existsSync, mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {REPO, git, manifest, project, spawn} from './operator.ts'

/** Packing and installing fetch the package's dependencies from the registry. */
const INSTALL = 180_000

const SKILL = '---\nname: x\ndescription: x\n---\n'

/**
 * The tarball `bun pm pack` writes for this checkout, installed into a new
 * Consumer Project outside it.
 */
async function installedConsumer() {
  const work = mkdtempSync(join(tmpdir(), 'operator-contract-pack-'))
  const packed = await spawn(
    ['bun', 'pm', 'pack', '--ignore-scripts', '--destination', work],
    {cwd: REPO}
  )
  if (packed.code !== 0) throw new Error(`bun pm pack failed: ${packed.stderr}`)
  const {version} = await manifest()
  const tarball = join(work, `fveracoechea-operator-${version}.tgz`)

  const root = await project({
    'package.json': '{"name":"consumer","type":"module","private":true}\n',
  })
  const added = await spawn(
    ['bun', 'add', '--dev', '--exact', tarball, '--ignore-scripts'],
    {cwd: root}
  )
  if (added.code !== 0) throw new Error(`bun add failed: ${added.stderr}`)
  return root
}

describe('the operator bin, installed from the packed tarball', () => {
  let root = ''

  beforeAll(async () => {
    root = await installedConsumer()
  }, INSTALL)

  function installedOperator(args: string[]) {
    return spawn([join(root, 'node_modules/.bin/operator'), ...args], {
      cwd: root,
    })
  }

  test('operator --version prints the packed version', async () => {
    const {version} = await manifest()
    expect(await installedOperator(['--version'])).toEqual({
      code: 0,
      stdout: `${version}\n`,
      stderr: '',
    })
  })

  test('the installed package leaves out the test support files', () => {
    const src = join(root, 'node_modules/@fveracoechea/operator/src')
    expect(existsSync(join(src, 'cli.ts'))).toBe(true)
    expect(
      ['effect-test.ts', 'git-test.ts', 'opencode-test.ts'].filter(name =>
        existsSync(join(src, 'lib', name))
      )
    ).toEqual([])
  })

  test('operator code-style finds the operator skills inside the installed package', async () => {
    await Bun.write(join(root, 'CODE_STYLE.md'), '# Style\n')
    await Bun.write(join(root, '.claude/skills/deep-modules/SKILL.md'), SKILL)
    const run = await installedOperator(['code-style'])
    expect(run.stderr).toBe('')
    expect(run.code).toBe(2)
    expect(run.stdout).toStartWith('CODE_STYLE.md: skill-linked: ')
    expect(run.stdout).toContain('`deep-modules`')
  })

  test('the installed ADR Workflow needs trusted guidance only for changes to ADRs', async () => {
    const installed = join(root, 'node_modules/@fveracoechea/operator')
    const guide = Bun.file(join(installed, 'docs/adr-guide.md'))
    expect(await guide.text()).toContain('Apply the rename test')
    expect(
      await Bun.file(
        join(
          installed,
          'skills/vendor/mattpocock/domain-modeling/ADR-FORMAT.md'
        )
      ).exists()
    ).toBe(true)
    await guide.delete()

    const consumer = await project({
      'docs/adr-guide.md': 'An untrusted copy of the guide.',
      'README.md': '# Consumer Project\n',
    })
    await git(consumer, 'init', '-b', 'main')
    await git(consumer, 'add', '.')
    await git(consumer, 'commit', '-m', 'base')
    const args = ['workflow', 'adr-review', '--base', 'main', '--profile', 'ci']
    const command = join(root, 'node_modules/.bin/operator')
    const clean = await spawn([command, ...args], {cwd: consumer})
    expect(clean.code).toBe(0)
    expect(clean.stdout).toContain('no-changes')

    await Bun.write(
      join(consumer, 'docs/adr/0001-example.md'),
      '# ADR-0001: An example\n'
    )
    const review = await spawn([command, ...args], {cwd: consumer})
    expect(review.code).toBe(1)
    expect(review.stdout).toContain(
      `Trusted ADR review guidance is unavailable at ${guide.name}`
    )
    expect(review.stdout).toContain('Reinstall the pinned Operator release')
  })
})
