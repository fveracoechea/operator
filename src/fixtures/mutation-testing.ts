import type {RunInput} from '../modules/mutation-testing/main.ts'

import {Effect} from 'effect'

import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'

/** Each Stryker run takes a few seconds, and longer on a busy machine. */
export const STRYKER = {timeout: 120_000}

export const ADULT =
  'export function isAdult(age: number) {\n  return age >= 18\n}\n'

export function adultTest(assertions: readonly string[]) {
  return [
    "import {expect, test} from 'bun:test'",
    "import {isAdult} from './adult'",
    "test('isAdult', () => {",
    ...assertions.map(line => `  ${line}`),
    '})',
    '',
  ].join('\n')
}

export const WEAK_TEST = adultTest(['expect(isAdult(18)).toBe(true)'])

export const MEMBERS = `export const className = 'member-list'
export const names = ['Zoe', 'Ann'].sort()
export function isAdult(age: number, verified = false) {
  return verified && age >= 18
}
`

export const VERIFIED = [
  'expect(isAdult(19, true)).toBe(true)',
  'expect(isAdult(17, true)).toBe(false)',
]

export const BOTH_EDGES = [
  'expect(isAdult(18)).toBe(true)',
  'expect(isAdult(17)).toBe(false)',
]

/**
 * Stryker reads this from the project root, and scores a mutant whose tests
 * outrun its 5 s default as `Timeout`, which hides a survivor when the suite
 * runs in parallel on a busy machine.
 */
const STRYKER_CONFIG = '{"timeoutMS": 60000}'

/** A throwaway project holding `files`, removed with the test's Scope. */
export const project = Effect.fn('MutationTestingFixture.project')(function* (
  files: Readonly<Record<string, string>>
) {
  const root = yield* Files.tempFolder
  yield* Effect.forEach(
    Object.entries(files),
    ([path, text]) => Files.writeText({path: `${root}/${path}`, text}),
    {discard: true, concurrency: 'unbounded'}
  )
  return ProjectRoot.make(root)
})

/** A project that runs `bun test`, with the `isAdult` unit and `files`. */
export const consumer = Effect.fn('MutationTestingFixture.consumer')(function* (
  files: Readonly<Record<string, string>>
) {
  return yield* project({
    'package.json': '{"scripts": {"test": "bun test"}}',
    'stryker.config.json': STRYKER_CONFIG,
    'src/adult.ts': ADULT,
    ...files,
  })
})

export interface ShellInput {
  readonly root: string
  readonly script: readonly string[]
}

/** Runs git and shell lines in the project, with a fixed author. */
export const shell = Effect.fn('MutationTestingFixture.shell')(function* (
  input: ShellInput
) {
  return yield* GitTest.shell({
    cwd: input.root,
    script: [
      'export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.com',
      'export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.com',
      ...input.script,
    ].join('\n'),
  })
})

/** Commits everything on main, then branches `feature` from it. */
export const onFeature = Effect.fn('MutationTestingFixture.onFeature')(
  function* (root: string) {
    yield* shell({
      root,
      script: [
        'git init -q -b main',
        "printf 'node_modules\\n' > .gitignore",
        'git add -A',
        'git commit -q -m base',
        'git switch -q -c feature',
      ],
    })
  }
)

/** The run's findings, and what `operator mutate` prints for them. */
export const mutate = Effect.fn('MutationTestingFixture.mutate')(function* (
  input: RunInput
) {
  const testing = yield* MutationTesting
  const mutated = yield* testing.run(input)
  return {mutated, stdout: MutationTesting.report(mutated)}
})

/** The survivor lines of a `operator mutate` report. */
export function survivors(stdout: string) {
  return stdout.split('\n').filter(line => line.includes(': survived: '))
}

/** The changed line each survivor names. */
export function survivorLines(stdout: string) {
  return survivors(stdout).map(line => line.split(':')[1])
}
