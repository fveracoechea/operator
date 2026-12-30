import type {ProjectRoot} from '../project/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  ADULT,
  adultTest,
  consumer,
  mutate,
  onFeature,
  shell,
  STRYKER,
  survivorLines,
  survivors,
  WEAK_TEST,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {MutationTesting} from './main.ts'

const {layer} = MutationTesting

const NOTHING = 'mutate: nothing to mutate (selection: focused).\n'

const CHILD = `${ADULT}\nexport function isChild(age: number) {\n  return age < 13\n}\n`

const VOTER = 'export function isVoter(age: number) {\n  return age >= 18\n}\n'

const VOTER_TEST = [
  "import {expect, test} from 'bun:test'",
  "import {isVoter} from './voter'",
  "test('isVoter', () => {",
  '  expect(isVoter(18)).toBe(true)',
  '})',
  '',
].join('\n')

/** IsAdult on line 2 and isChild on line 15, far enough apart to merge apart. */
const PADDED = `${ADULT}${'\n'.repeat(10)}export function isChild(age: number) {\n  return age < 13\n}\n`

interface WriteInput {
  readonly root: string
  readonly files: Readonly<Record<string, string>>
}

const write = Effect.fn('MutationTestingRoundTest.write')(function* (
  input: WriteInput
) {
  yield* Effect.forEach(
    Object.entries(input.files),
    ([path, text]) => Files.writeText({path: `${input.root}/${path}`, text}),
    {discard: true, concurrency: 'unbounded'}
  )
})

/** A repo on main with the unit and a test that misses `age >= 18` to `true`. */
const weakTestOnMain = Effect.fn('MutationTestingRoundTest.weakTestOnMain')(
  function* (files: Readonly<Record<string, string>> = {}) {
    const root = yield* consumer({'src/adult.test.ts': WEAK_TEST, ...files})
    yield* onFeature(root)
    return root
  }
)

/** Edits the test only: one more check that still misses the survivor. */
const editTest = Effect.fn('MutationTestingRoundTest.editTest')(function* (
  root: string
) {
  yield* write({
    root,
    files: {
      'src/adult.test.ts': adultTest([
        'expect(isAdult(18)).toBe(true)',
        'expect(isAdult(40)).toBe(true)',
      ]),
    },
  })
})

/** Commits everything on the current branch, and returns the commit. */
const commit = Effect.fn('MutationTestingRoundTest.commit')(function* (
  root: string
) {
  return yield* shell({
    root,
    script: ['git add -A', 'git commit -q -m change', 'git rev-parse HEAD'],
  })
})

/** Commits `files` on main, then merges main into feature. */
const mergeMain = Effect.fn('MutationTestingRoundTest.mergeMain')(function* (
  input: WriteInput
) {
  const {root} = input
  yield* shell({root, script: ['git switch -q main']})
  yield* write(input)
  yield* commit(root)
  yield* shell({
    root,
    script: ['git switch -q feature', 'git merge -q --no-edit main'],
  })
})

/** Merges main into feature, which must leave `path` in conflict. */
const mergeMainInConflict = Effect.fn(
  'MutationTestingRoundTest.mergeMainInConflict'
)(function* (root: string) {
  return yield* shell({
    root,
    script: [
      'git merge -q main >/dev/null 2>&1 || true',
      'git diff --name-only --diff-filter=U',
    ],
  })
})

interface RoundInput {
  readonly root: ProjectRoot
  readonly round: string
}

/** A review round's run: the lines the branch changed since `round`. */
const changedOnly = Effect.fn('MutationTestingRoundTest.changedOnly')(
  function* (input: RoundInput) {
    return yield* mutate({
      root: input.root,
      since: {ref: input.round, base: 'main', testEdits: 'ignore'},
    })
  }
)

describe('MutationTesting.run since a ref, for an agent and for the review round', () => {
  test(
    'a changed test adds its whole unit, so an agent sees whether the tests it changed can fail',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* weakTestOnMain()
          yield* editTest(root)
          const {stdout} = yield* mutate({
            root,
            since: {ref: 'main', testEdits: 'whole-unit'},
          })
          expect(survivors(stdout)).toEqual([
            'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`',
          ])
        }),
      }),
    STRYKER
  )

  test('changedOnly mutates no line the branch does not change, so a changed test adds nothing', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* weakTestOnMain()
        yield* editTest(root)
        const {stdout} = yield* mutate({
          root,
          since: {ref: 'main', testEdits: 'ignore'},
        })
        expect(stdout).toBe(NOTHING)
      }),
    }))

  test(
    'changedOnly still mutates the changed lines of the unit',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* weakTestOnMain()
          yield* editTest(root)
          yield* write({root, files: {'src/adult.ts': CHILD}})
          const {stdout} = yield* mutate({
            root,
            since: {ref: 'main', testEdits: 'ignore'},
          })
          const lines = survivorLines(stdout)
          expect(lines).toContain('6')
          expect(lines).not.toContain('2')
        }),
      }),
    STRYKER
  )
})

describe('MutationTesting.run since a ref with a base, after the branch merges its base', () => {
  test('a merged base file adds nothing', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* weakTestOnMain()
        yield* editTest(root)
        const round = yield* commit(root)
        yield* mergeMain({root, files: {'src/voter.ts': VOTER}})
        const {stdout} = yield* changedOnly({root, round})
        expect(stdout).toBe(NOTHING)
      }),
    }))

  test('a merged base line in a file the branch also changes adds nothing', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* weakTestOnMain()
        yield* write({root, files: {'src/adult.ts': CHILD}})
        const round = yield* commit(root)
        yield* mergeMain({
          root,
          files: {'src/adult.ts': ADULT.replace('age >= 18', 'age > 17')},
        })
        const {stdout} = yield* changedOnly({root, round})
        expect(stdout).toBe(NOTHING)
      }),
    }))

  test('a merged base file adds nothing when the merge had a conflict', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* weakTestOnMain()
        yield* write({root, files: {'src/adult.ts': ADULT.replace('18', '21')}})
        const round = yield* commit(root)
        yield* shell({root, script: ['git switch -q main']})
        yield* write({
          root,
          files: {
            'src/adult.ts': ADULT.replace('18', '16'),
            'src/voter.ts': VOTER,
          },
        })
        yield* commit(root)
        yield* shell({root, script: ['git switch -q feature']})
        const conflicts = yield* mergeMainInConflict(root)
        expect(conflicts).toBe('src/adult.ts')
        yield* shell({root, script: ['git checkout --ours src/adult.ts']})
        yield* commit(root)
        const {stdout} = yield* changedOnly({root, round})
        expect(stdout).toBe(NOTHING)
      }),
    }))

  test(
    'a merged base line in a file the branch changes still counts when a conflict was resolved by hand',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* weakTestOnMain({'src/adult.ts': PADDED})
          yield* write({
            root,
            files: {'src/adult.ts': PADDED.replace('18', '17')},
          })
          const round = yield* commit(root)
          yield* shell({root, script: ['git switch -q main']})
          yield* write({
            root,
            files: {
              'src/adult.ts': PADDED.replace('18', '16').replace('13', '12'),
            },
          })
          yield* commit(root)
          yield* shell({root, script: ['git switch -q feature']})
          const conflicts = yield* mergeMainInConflict(root)
          expect(conflicts).toBe('src/adult.ts')
          yield* write({
            root,
            files: {
              'src/adult.ts': PADDED.replace('18', '15').replace('13', '12'),
            },
          })
          yield* commit(root)
          const {stdout} = yield* changedOnly({root, round})
          const lines = survivorLines(stdout)
          expect(lines).toContain('2')
          expect(lines).toContain('15')
        }),
      }),
    STRYKER
  )

  test(
    'a file the branch edits after the round is still mutated, and the merged one is not',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* weakTestOnMain()
          yield* editTest(root)
          const round = yield* commit(root)
          yield* mergeMain({
            root,
            files: {'src/voter.ts': VOTER, 'src/voter.test.ts': VOTER_TEST},
          })
          yield* write({root, files: {'src/adult.ts': CHILD}})
          yield* commit(root)
          const {stdout} = yield* changedOnly({root, round})
          const units = survivors(stdout).map(line => line.split(':')[0])
          expect(units).toContain('src/adult.ts')
          expect(units).not.toContain('src/voter.ts')
        }),
      }),
    STRYKER
  )

  test('after a force push rewrites the round commit, the diff starts at its merge base with HEAD', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* weakTestOnMain()
        yield* write({root, files: {'src/kept.ts': 'export const a = 1\n'}})
        const round = yield* commit(root)
        yield* shell({root, script: ['git commit -q --amend -m reworded']})
        const {stdout} = yield* changedOnly({root, round})
        const untested = stdout
          .split('\n')
          .filter(line => line.includes(': untested: '))
          .map(line => line.slice(0, line.indexOf(':')))
        expect(untested).toEqual(['src/kept.ts'])
      }),
    }))
})

describe('MutationTesting.run, a unit whose beside tests run no test', () => {
  test(
    'a unit whose every beside suite skips is not tested, and lists no survivor',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': [
              "import {describe, expect, test} from 'bun:test'",
              "import {isAdult} from './adult'",
              "describe.skipIf(true)('isAdult', () => {",
              "  test('18', () => expect(isAdult(18)).toBe(true))",
              '})',
              '',
            ].join('\n'),
          })
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts'],
          })
          expect(mutated.failures).toEqual([])
          expect(MutationTesting.passes(mutated)).toBe(false)
          expect(survivors(stdout)).toEqual([])
          expect(stdout).toStartWith(
            "src/adult.ts: not tested: The tests beside this unit ran no test (1 skipped), so no mutant ran. Run `bun run test --bail 'src/adult.test.ts'` to see why.\n"
          )
        }),
      }),
    STRYKER
  )

  test(
    'a unit whose beside tests run and miss a mutant still lists the survivor, also with a suite that skips',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': [
              WEAK_TEST,
              "test.skip('17', () => expect(isAdult(17)).toBe(false))",
              '',
            ].join('\n'),
          })
          const {stdout} = yield* mutate({root, files: ['src/adult.ts']})
          expect(stdout).not.toContain(': not tested: ')
          expect(survivors(stdout)).toEqual([
            'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`',
          ])
        }),
      }),
    STRYKER
  )
})
