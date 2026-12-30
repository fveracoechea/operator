import {describe, expect, test} from 'bun:test'
import {join} from 'node:path'

import {git, operator, printed, project} from './operator.ts'

/** Each run starts Stryker, which takes a few seconds. */
const STRYKER = {timeout: 60_000}

/** The three frozen line formats, as the agent review parses them. */
const SURVIVED =
  /^(?<at>[^\s:][^:]*:\d+): survived: (?<mutator>\w+): `.*` to `.*`$/
const UNTESTED = /^(?<unit>[^\s:][^:]*): untested: /
const NOT_TESTED = /^(?<unit>[^\s:][^:]*): not tested: /

const ADULT = 'export function isAdult(age: number) {\n  return age >= 18\n}\n'

function adultTest(assertions: string[]) {
  return [
    "import {expect, test} from 'bun:test'",
    "import {isAdult} from './adult'",
    "test('isAdult', () => {",
    ...assertions.map(line => `  ${line}`),
    '})',
    '',
  ].join('\n')
}

const WEAK_TEST = adultTest(['expect(isAdult(18)).toBe(true)'])
const STRONG_TEST = adultTest([
  'expect(isAdult(18)).toBe(true)',
  'expect(isAdult(17)).toBe(false)',
])

function consumer(files: Record<string, string>) {
  return project({
    '.gitignore': 'node_modules\n',
    'package.json': JSON.stringify({scripts: {test: 'bun test'}}),
    'src/adult.ts': ADULT,
    ...files,
  })
}

/**
 * The lines in one of the three frozen formats, since every other line is free
 * text.
 */
function parsed(stdout: string) {
  return printed(stdout).filter(line =>
    [SURVIVED, UNTESTED, NOT_TESTED].some(format => format.test(line))
  )
}

function untestedUnits(stdout: string) {
  return printed(stdout).flatMap(line => {
    const unit = UNTESTED.exec(line)?.groups?.unit
    return unit === undefined ? [] : [unit]
  })
}

/** Commits everything on the current branch, and returns the commit. */
async function commit(root: string, message: string) {
  await git(root, 'add', '.')
  await git(root, 'commit', '--quiet', '-m', message)
  return (await git(root, 'rev-parse', 'HEAD')).trim()
}

/** A repo whose `feature` branch starts from `main`. */
async function repo(files: Record<string, string>) {
  const root = await consumer(files)
  await git(root, 'init', '--quiet', '--initial-branch=main')
  await commit(root, 'base')
  await git(root, 'switch', '--quiet', '-c', 'feature')
  return root
}

describe('operator mutate, the three line formats', () => {
  test(
    'a survivor is one line naming the file, the line, the mutator and both snippets, and the run exits 2',
    async () => {
      const root = await consumer({'src/adult.test.ts': WEAK_TEST})
      const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
      expect(run.stderr).toBe('')
      expect(run.code).toBe(2)
      const [survivor, ...rest] = parsed(run.stdout)
      expect(survivor).toMatch(SURVIVED)
      expect(SURVIVED.exec(survivor ?? '')?.groups?.at).toBe('src/adult.ts:2')
      expect(survivor).toContain('`age >= 18`')
      expect(rest).toEqual([])
      expect(run.stdout).toMatch(/^[\x20-\x7e\n]*$/)
    },
    STRYKER
  )

  test('a unit with no test beside it is the untested line, and runs no mutant', async () => {
    const root = await consumer({})
    const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
    expect(run.code).toBe(2)
    const [first] = printed(run.stdout)
    expect(UNTESTED.exec(first ?? '')?.groups?.unit).toBe('src/adult.ts')
  })

  test(
    'a unit whose beside tests run no test is the not tested line, with no survivor',
    async () => {
      const root = await consumer({
        'src/adult.test.ts': [
          "import {describe, expect, test} from 'bun:test'",
          "import {isAdult} from './adult'",
          "describe.skipIf(true)('isAdult', () => {",
          "  test('18', () => expect(isAdult(18)).toBe(true))",
          '})',
          '',
        ].join('\n'),
      })
      const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
      expect(run.code).toBe(2)
      const found = printed(run.stdout)
      expect(NOT_TESTED.exec(found[0] ?? '')?.groups?.unit).toBe('src/adult.ts')
      expect(found.filter(line => SURVIVED.test(line))).toEqual([])
    },
    STRYKER
  )

  test(
    'a unit whose tests kill every mutant prints one summary line, and exits 0',
    async () => {
      const root = await consumer({'src/adult.test.ts': STRONG_TEST})
      const run = await operator(['mutate', 'src/adult.test.ts'], {cwd: root})
      expect(run.code).toBe(0)
      expect(printed(run.stdout)).toHaveLength(1)
      expect(parsed(run.stdout)).toEqual([])
    },
    STRYKER
  )
})

describe('operator mutate, flags and settings', () => {
  test('--project names the project to run in', async () => {
    const root = await consumer({})
    const run = await operator([
      'mutate',
      '--project',
      root,
      join(root, 'src/adult.ts'),
    ])
    expect(run.code).toBe(2)
    expect(run.stdout).toStartWith('src/adult.ts: untested: ')
  })

  test(
    'survivors at or above operator.mutate.break exit 0, and still print',
    async () => {
      const root = await consumer({
        'package.json': JSON.stringify({
          scripts: {test: 'bun test'},
          operator: {mutate: {break: 50}},
        }),
        'src/adult.test.ts': WEAK_TEST,
      })
      const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
      expect(run.code).toBe(0)
      expect(
        printed(run.stdout).filter(line => SURVIVED.test(line))
      ).toHaveLength(1)
    },
    STRYKER
  )

  test('--since mutates the files changed since the merge base, and skips operator.mutate.ignore', async () => {
    const root = await repo({
      'package.json': JSON.stringify({
        scripts: {test: 'bun test'},
        operator: {mutate: {ignore: ['src/legacy/**']}},
      }),
    })
    await Bun.write(join(root, 'src/new.ts'), 'export const a = 1\n')
    await Bun.write(join(root, 'src/legacy/old.ts'), 'export const a = 1\n')
    const run = await operator(['mutate', '--since', 'main'], {cwd: root})
    expect(run.code).toBe(2)
    expect(untestedUnits(run.stdout)).toContain('src/new.ts')
    expect(run.stdout).not.toContain('src/legacy/old.ts')
  })

  test('--since with nothing to mutate prints one line, and exits 0', async () => {
    const root = await repo({})
    const run = await operator(['mutate', '--since', 'main'], {cwd: root})
    expect(run).toEqual({
      code: 0,
      stdout: expect.stringMatching(/^.+\n$/),
      stderr: '',
    })
  })

  test('--changed-only leaves out the unit of a changed test', async () => {
    const root = await repo({'src/adult.test.ts': WEAK_TEST})
    await Bun.write(join(root, 'src/adult.test.ts'), STRONG_TEST)
    const run = await operator(
      ['mutate', '--since', 'main', '--changed-only'],
      {
        cwd: root,
      }
    )
    expect(run.code).toBe(0)
    expect(parsed(run.stdout)).toEqual([])
  })

  test('--base leaves out the files a merge of the base brought in after --since', async () => {
    const root = await repo({})
    await Bun.write(join(root, 'src/mine.ts'), 'export const a = 1\n')
    const round = await commit(root, 'round')
    await git(root, 'switch', '--quiet', 'main')
    await Bun.write(join(root, 'src/theirs.ts'), 'export const b = 1\n')
    await commit(root, 'main moves on')
    await git(root, 'switch', '--quiet', 'feature')
    await git(root, 'merge', '--quiet', '--no-edit', 'main')
    await Bun.write(join(root, 'src/mine.ts'), 'export const a = 2\n')

    const since = await operator(['mutate', '--since', round], {cwd: root})
    const base = await operator(
      ['mutate', '--since', round, '--base', 'main'],
      {
        cwd: root,
      }
    )
    expect([since.code, base.code]).toEqual([2, 2])
    expect(untestedUnits(since.stdout)).toEqual([
      'src/mine.ts',
      'src/theirs.ts',
    ])
    expect(untestedUnits(base.stdout)).toEqual(['src/mine.ts'])
  })

  test('--shard i/n runs one shard, and a shard with no unit has nothing to mutate', async () => {
    const root = await consumer({'src/other.ts': ADULT})
    const first = await operator(
      ['mutate', 'src/adult.ts', 'src/other.ts', '--shard', '1/2'],
      {cwd: root}
    )
    const second = await operator(
      ['mutate', 'src/adult.ts', 'src/other.ts', '--shard', '2/2'],
      {cwd: root}
    )
    expect(
      [first, second]
        .map(run => untestedUnits(run.stdout))
        .flat()
        .toSorted()
    ).toEqual(['src/adult.ts', 'src/other.ts'])
    expect(untestedUnits(first.stdout)).toHaveLength(1)
    const empty = await operator(['mutate', 'src/adult.ts', '--shard', '2/2'], {
      cwd: root,
    })
    expect(empty).toEqual({
      code: 0,
      stdout: expect.stringMatching(/^.+\n$/),
      stderr: '',
    })
  })

  test('--time-limit takes a number of minutes', async () => {
    const root = await consumer({})
    const run = await operator(
      ['mutate', 'src/adult.ts', '--time-limit', '5'],
      {
        cwd: root,
      }
    )
    expect(run.code).toBe(2)
    expect(run.stdout).toStartWith('src/adult.ts: untested: ')
  })

  test.each([0, 100])(
    'a time limit that runs out exits 4 with break %i, with an error on stderr',
    async threshold => {
      const root = await consumer({
        'package.json': JSON.stringify({
          operator: {mutate: {break: threshold}},
        }),
        'src/adult.test.ts': STRONG_TEST,
      })
      const run = await operator(
        ['mutate', 'src/adult.ts', '--time-limit', '0.00001'],
        {cwd: root}
      )
      expect(run.code).toBe(4)
      expect(run.stderr).toStartWith('error: ')
    },
    STRYKER
  )

  test('settings that do not decode exit 3', async () => {
    const root = await consumer({
      'package.json': JSON.stringify({operator: {mutate: {break: 'all'}}}),
    })
    const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
  })

  test(
    'beside tests that fail before any mutant runs exit 4, with an error on stderr',
    async () => {
      const root = await consumer({
        'src/adult.test.ts': adultTest(['expect(isAdult(18)).toBe(false)']),
      })
      const run = await operator(['mutate', 'src/adult.ts'], {cwd: root})
      expect(run.code).toBe(4)
      expect(run.stderr).toStartWith('error: ')
    },
    STRYKER
  )
})

describe('operator mutate, usage errors exit 1 and mutate nothing', () => {
  test.each([
    ['no file and no --since', []],
    ['--base without --since', ['src/adult.ts', '--base', 'main']],
    ['--changed-only without --since', ['src/adult.ts', '--changed-only']],
    ['a file that does not exist', ['src/missing.ts']],
    ['a file it never mutates', ['src/schemas.generated.ts']],
    ['a test with no unit beside it', ['src/orphan.test.ts']],
    ['a shard past the shard count', ['src/adult.ts', '--shard', '3/2']],
    ['a shard that is not i/n', ['src/adult.ts', '--shard', '1']],
    ['a shard numbered from 0', ['src/adult.ts', '--shard', '0/2']],
    [
      'a time limit that is not a positive number',
      ['src/adult.ts', '--time-limit', '0'],
    ],
    [
      'a time limit that is not a number',
      ['src/adult.ts', '--time-limit', 'soon'],
    ],
  ])('%s', async (_, args) => {
    const root = await consumer({
      'src/schemas.generated.ts': 'export const a = 1\n',
      'src/orphan.test.ts': '',
    })
    const run = await operator(['mutate', ...args], {cwd: root})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
    expect(run.stderr).not.toBe('')
  })

  test('a --since ref with no merge base', async () => {
    const root = await repo({})
    const run = await operator(['mutate', '--since', 'nope'], {cwd: root})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })
})
