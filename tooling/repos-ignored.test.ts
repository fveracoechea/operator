import {afterAll, beforeAll, describe, expect, test} from 'bun:test'
import {Schema} from 'effect'
import {cp, mkdtemp, rm, symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const REPO = join(import.meta.dir, '..')

const PROBE = `repos/ignored-probe-${crypto.randomUUID().slice(0, 8)}`

/** A project's own folder of the same name, which every tool still reads. */
const NESTED = `tooling/repos/kept-probe-${crypto.randomUUID().slice(0, 8)}/broken.ts`

/** Source that every tool would fail, so a tool that reads it shows up. */
const files = {
  [`${PROBE}/broken.ts`]:
    'var unused = 1;;\nexport const count: number = "three"\n',
  [`${PROBE}/broken.test.ts`]:
    "import {expect, test} from 'bun:test'\n\ntest('vendored probe', () => expect(1).toBe(2))\n",
  [`${PROBE}/test/orphan.test.ts`]:
    "import {expect, test} from 'bun:test'\n\ntest('orphan', () => expect(1).toBe(1))\n",
}

const LintReport = Schema.Struct({
  diagnostics: Schema.Array(Schema.Struct({filename: Schema.String})),
  number_of_files: Schema.Number,
})

interface SpawnInput {
  readonly command: string[]
  readonly cwd: string
}

async function spawn(input: SpawnInput) {
  const child = Bun.spawn(input.command, {
    cwd: input.cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return {stdout, stderr, exitCode, output: `${stdout}${stderr}`}
}

let tree = REPO

/** Runs in the copy that holds the probes, so the real tree never does. */
async function run(command: string[]) {
  return spawn({command, cwd: tree})
}

async function runInRepo(command: string[]) {
  return spawn({command, cwd: REPO})
}

async function writeProbe(root: string) {
  await Promise.all(
    Object.entries(files).map(async ([path, text]) =>
      Bun.write(join(root, path), text)
    )
  )
}

async function lines(command: string[]) {
  const {stdout} = await runInRepo(command)
  return stdout.split('\0').filter(Boolean)
}

/**
 * Every tool runs in a copy of the tracked files plus the probes, so a killed
 * run leaves nothing in the real tree that every tool there ignores, and a
 * probe that another test writes into the real tree meanwhile never reaches the
 * copy.
 */
async function copyOfTrackedTree() {
  const root = await mkdtemp(join(tmpdir(), 'operator-repos-ignored-'))
  const [tracked, deleted] = await Promise.all([
    lines(['git', 'ls-files', '-z']),
    lines(['git', 'ls-files', '-z', '--deleted']),
  ])
  const gone = new Set(deleted)
  await Promise.all(
    tracked
      .filter(path => !gone.has(path))
      .map(async path =>
        cp(join(REPO, path), join(root, path), {verbatimSymlinks: true})
      )
  )
  await symlink(join(REPO, 'node_modules'), join(root, 'node_modules'))
  await writeProbe(root)
  await Bun.write(join(root, NESTED), files[`${PROBE}/broken.ts`] ?? '')
  return root
}

const copies: string[] = []

beforeAll(async () => {
  tree = await copyOfTrackedTree()
  copies.push(tree)
}, 60_000)

afterAll(async () => {
  await Promise.all(
    copies.map(async path => rm(path, {recursive: true, force: true}))
  )
})

describe('the vendored repos/ folder', () => {
  test.each(['lint', 'lint:effect'])(
    '%s reads no file in it',
    async script => {
      const {stdout} = await run(['bun', 'run', script, '-f', 'json', PROBE])
      const report = Schema.decodeUnknownSync(LintReport)(JSON.parse(stdout))
      expect(report.diagnostics).toEqual([])
      expect(report.number_of_files).toBe(0)
    },
    60_000
  )

  test('the format check reads no file in it', async () => {
    const {exitCode, output} = await run([
      'bun',
      'fmt',
      '--no-script',
      '--check',
      '--no-error-on-unmatched-pattern',
      PROBE,
    ])
    expect(output).not.toContain(PROBE)
    expect(exitCode).toBe(0)
  })

  test.each(['lint', 'lint:effect'])(
    '%s reads a nested folder of the same name',
    async script => {
      const {stdout} = await run(['bun', 'run', script, '-f', 'json', NESTED])
      expect(JSON.parse(stdout)).toMatchObject({number_of_files: 1})
    },
    60_000
  )

  test('the format check reads a nested folder of the same name', async () => {
    const {exitCode, output} = await run([
      'bun',
      'fmt',
      '--no-script',
      '--check',
      NESTED,
    ])
    expect(output).toContain(NESTED)
    expect(exitCode).toBe(1)
  })

  test.each([
    {project: '.', reads: 'tooling'},
    {project: 'src', reads: 'src'},
  ])(
    'the typecheck of project $project reads no file in it',
    async ({project, reads}) => {
      const {stdout, exitCode} = await runInRepo([
        'bun',
        'check',
        '--no-script',
        '--listFilesOnly',
        '-p',
        project,
      ])
      expect(exitCode).toBe(0)
      expect(stdout).toContain(join(REPO, reads, ''))
      expect(stdout).not.toContain(join(REPO, 'repos', ''))
    },
    60_000
  )

  test('bun test runs no test in it', async () => {
    const {output} = await run(['bun', 'test', PROBE])
    expect(output).not.toContain('vendored probe')
    expect(output).not.toContain('orphan')
  })

  test('operator structure reports no test in it', async () => {
    const copy = tree
    const {output, exitCode} = await run([
      'bun',
      'src/cli.ts',
      'structure',
      '--project',
      copy,
    ])
    expect(output).not.toContain(PROBE)
    expect(exitCode).toBe(0)
  }, 60_000)

  test('operator mutate never mutates a file in it', async () => {
    const {stderr, exitCode} = await run([
      'bun',
      'src/cli.ts',
      'mutate',
      `${PROBE}/broken.ts`,
    ])
    expect(stderr).toContain('operator.mutate.ignore names it')
    expect(exitCode).toBe(1)
  }, 120_000)
})
