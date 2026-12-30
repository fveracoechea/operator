import {afterEach, describe, expect, test} from 'bun:test'
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

/**
 * The copy half of the `sync-skills` composite action, which is bash a
 * subscriber runs on its own repo, so these tests spawn it.
 *
 * @see tooling/README.md, section `sync-skills-action.test.ts`
 */
const script = resolve(
  import.meta.dir,
  '../.github/actions/sync-skills/sync.sh'
)

const SENTINEL = '.operator-managed'

const scratch: string[] = []

/** `readdir` order is filesystem order, so a name assertion has to sort. */
async function names(dir: string) {
  return (await readdir(dir)).sort()
}

async function tempDir(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), `operator-${prefix}-`))
  scratch.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(scratch.splice(0).map(dir => rm(dir, {recursive: true})))
})

/** A skill tree of `<category>/<name>/SKILL.md`, as operator publishes it. */
async function sourceTree(skills: Record<string, string>) {
  const dir = await tempDir('source')
  await Promise.all(
    Object.entries(skills).map(async ([path, body]) => {
      await mkdir(join(dir, path), {recursive: true})
      await writeFile(join(dir, path, 'SKILL.md'), body)
    })
  )
  return dir
}

interface SyncResult {
  changed: string
  added: string
  updated: string
  removed: string
  dirs: string
  log: string
}

/**
 * `skip` is left off unless a test passes one, so the three-argument call a
 * caller can still make stays covered.
 */
async function sync(
  source: string,
  dest: string,
  agents: string,
  skip?: string
) {
  const argv = [script, source, dest, agents]
  if (skip !== undefined) argv.push(skip)

  const proc = Bun.spawn(['bash', ...argv], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, log, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0) throw new Error(`sync.sh exited ${code}:\n${log}`)

  const result: Record<string, string> = {log}
  for (const line of stdout.trim().split('\n')) {
    const [key, ...rest] = line.split('=')
    result[key] = rest.join('=')
  }
  return result as unknown as SyncResult
}

const twoSkills = {
  'tooling/alpha': '---\nname: alpha\n---\nAlpha.\n',
  'frontend/beta': '---\nname: beta\n---\nBeta.\n',
}

describe('sync.sh', () => {
  test('both agents migrate managed unit-testing to the published testing skill', async () => {
    const dest = await tempDir('dest')
    const agents = 'claude-code,opencode'
    const previous = await sourceTree({'tooling/unit-testing': 'Old guidance'})
    const current = resolve(import.meta.dir, '../skills')
    await sync(previous, dest, agents)

    await sync(current, dest, agents)
    await Promise.all(
      ['.claude/skills', '.agents/skills'].map(async tree => {
        const root = join(dest, tree)
        expect(await names(root)).not.toContain('unit-testing')
        expect(await Bun.file(join(root, 'testing/SKILL.md')).text()).toContain(
          'name: testing'
        )
      })
    )
  })

  test('writes both agent trees, each with a sentinel', async () => {
    const source = await sourceTree(twoSkills)
    const dest = await tempDir('dest')

    const result = await sync(source, dest, 'claude-code,opencode')

    expect(result.changed).toBe('true')
    expect(result.added).toBe('alpha,beta')
    expect(result.updated).toBe('')
    expect(result.dirs).toBe('.agents/skills .claude/skills')

    await Promise.all(
      ['.claude/skills', '.agents/skills'].map(async tree => {
        expect(await names(join(dest, tree))).toEqual(['alpha', 'beta'])
        const sentinel = Bun.file(join(dest, tree, 'alpha', SENTINEL))
        expect(await sentinel.text()).toContain('fveracoechea/operator')
      })
    )
  })

  test('the sentinel carries no ref, no SHA and no date', async () => {
    const source = await sourceTree(twoSkills)
    const dest = await tempDir('dest')
    await sync(source, dest, 'claude-code')

    const sentinel = await Bun.file(
      join(dest, '.claude/skills/alpha', SENTINEL)
    ).text()
    expect(sentinel).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(sentinel).not.toMatch(/[0-9a-f]{7,}/)
  })

  test('a second run with the same source changes nothing', async () => {
    const source = await sourceTree(twoSkills)
    const dest = await tempDir('dest')
    await sync(source, dest, 'claude-code,opencode')

    const result = await sync(source, dest, 'claude-code,opencode')

    expect(result.changed).toBe('false')
    expect(result.added).toBe('')
    expect(result.updated).toBe('')
    expect(result.removed).toBe('')
  })

  test('a changed skill is an update, not an addition', async () => {
    const dest = await tempDir('dest')
    await sync(await sourceTree(twoSkills), dest, 'claude-code')

    const result = await sync(
      await sourceTree({...twoSkills, 'tooling/alpha': 'Alpha, edited.\n'}),
      dest,
      'claude-code'
    )

    expect(result.updated).toBe('alpha')
    expect(result.added).toBe('')
  })

  test('the sweep removes a retired skill and leaves an unmanaged one alone', async () => {
    const dest = await tempDir('dest')
    await sync(await sourceTree(twoSkills), dest, 'claude-code,opencode')

    const mine = join(dest, '.claude/skills/mine')
    await mkdir(mine, {recursive: true})
    await writeFile(join(mine, 'SKILL.md'), '---\nname: mine\n---\nMine.\n')

    const retired = {'tooling/alpha': twoSkills['tooling/alpha']}
    const result = await sync(
      await sourceTree(retired),
      dest,
      'claude-code,opencode'
    )

    expect(result.removed).toBe('beta')
    expect(result.changed).toBe('true')
    expect(await names(join(dest, '.claude/skills'))).toEqual(['alpha', 'mine'])
    expect(await names(join(dest, '.agents/skills'))).toEqual(['alpha'])
    expect(await Bun.file(join(mine, 'SKILL.md')).text()).toContain('Mine.')
  })

  test('a skipped skill is not copied, and its destination is untouched', async () => {
    const dest = await tempDir('dest')

    const mine = join(dest, '.claude/skills/alpha')
    await mkdir(mine, {recursive: true})
    await writeFile(join(mine, 'SKILL.md'), 'Alpha, as this repo writes it.\n')

    const result = await sync(
      await sourceTree(twoSkills),
      dest,
      'claude-code',
      'alpha'
    )

    expect(await Bun.file(join(mine, 'SKILL.md')).text()).toBe(
      'Alpha, as this repo writes it.\n'
    )
    expect(await Bun.file(join(mine, SENTINEL)).exists()).toBe(false)
    expect(await names(join(dest, '.claude/skills'))).toEqual(['alpha', 'beta'])

    expect(result.added).toBe('beta')
    expect(result.updated).toBe('')
    expect(result.removed).toBe('')
  })

  test('a skipped skill kept as a symlink is still a symlink after the run', async () => {
    const dest = await tempDir('dest')

    await mkdir(join(dest, 'skills/alpha'), {recursive: true})
    await writeFile(
      join(dest, 'skills/alpha/SKILL.md'),
      'Alpha, this repo owns it.\n'
    )
    await mkdir(join(dest, '.claude/skills'), {recursive: true})
    await symlink('../../skills/alpha', join(dest, '.claude/skills/alpha'))

    const result = await sync(
      await sourceTree(twoSkills),
      dest,
      'claude-code',
      'alpha'
    )

    const link = join(dest, '.claude/skills/alpha')
    expect((await lstat(link)).isSymbolicLink()).toBe(true)
    expect(await readlink(link)).toBe('../../skills/alpha')
    expect(await Bun.file(join(dest, 'skills/alpha/SKILL.md')).text()).toBe(
      'Alpha, this repo owns it.\n'
    )

    expect(result.updated).toBe('')
  })

  test('without skip, that symlink is replaced by a copy, which is the control for the skip tests', async () => {
    const dest = await tempDir('dest')
    await mkdir(join(dest, 'skills/alpha'), {recursive: true})
    await writeFile(
      join(dest, 'skills/alpha/SKILL.md'),
      'Alpha, this repo owns it.\n'
    )
    await mkdir(join(dest, '.claude/skills'), {recursive: true})
    await symlink('../../skills/alpha', join(dest, '.claude/skills/alpha'))

    const result = await sync(await sourceTree(twoSkills), dest, 'claude-code')

    expect(result.updated).toBe('alpha')
    const link = join(dest, '.claude/skills/alpha')
    expect((await lstat(link)).isSymbolicLink()).toBe(false)
    expect(await Bun.file(join(link, SENTINEL)).exists()).toBe(true)
  })

  test('the sweep leaves a skipped name alone once operator retires it', async () => {
    const dest = await tempDir('dest')
    await sync(await sourceTree(twoSkills), dest, 'claude-code')

    const retired = {'tooling/alpha': twoSkills['tooling/alpha']}
    const result = await sync(
      await sourceTree(retired),
      dest,
      'claude-code',
      'beta'
    )

    expect(await names(join(dest, '.claude/skills'))).toEqual(['alpha', 'beta'])
    expect(
      await Bun.file(join(dest, '.claude/skills/beta', SENTINEL)).exists()
    ).toBe(true)

    expect(result.removed).toBe('')
    expect(result.changed).toBe('false')
  })

  test('skipping every published skill is a silent run, not a failure', async () => {
    const dest = await tempDir('dest')

    const result = await sync(
      await sourceTree(twoSkills),
      dest,
      'claude-code',
      'alpha, beta'
    )

    expect(result.changed).toBe('false')
    expect(result.added).toBe('')
    expect(await names(join(dest, '.claude/skills'))).toEqual([])
  })

  test('a skip name operator does not publish changes nothing', async () => {
    const dest = await tempDir('dest')

    const result = await sync(
      await sourceTree(twoSkills),
      dest,
      'claude-code',
      'gamma'
    )

    expect(result.added).toBe('alpha,beta')
  })

  test('an unknown agent fails the run', async () => {
    const source = await sourceTree(twoSkills)
    const dest = await tempDir('dest')

    await expect(sync(source, dest, 'codex')).rejects.toThrow('unknown agent')
  })

  test('a source tree with no skill fails the run', async () => {
    const source = await tempDir('source')
    const dest = await tempDir('dest')

    await expect(sync(source, dest, 'claude-code')).rejects.toThrow(
      'no SKILL.md'
    )
  })
})
