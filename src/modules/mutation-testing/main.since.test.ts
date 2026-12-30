import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  ADULT,
  consumer,
  mutate,
  onFeature,
  shell,
  STRYKER,
  survivorLines,
  WEAK_TEST,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {MutationTesting} from './main.ts'

const {layer} = MutationTesting

interface AgeCheckInput {
  readonly middle: string
  readonly teen: number
}

/** IsAdult on line 2, `middle` after it, and isTeen last. */
function ageCheck(input: AgeCheckInput) {
  return `export function isAdult(age: number) {\n  return age >= 18\n}\n${input.middle}\nexport function isTeen(age: number) {\n  return age >= ${input.teen}\n}\n`
}

describe('MutationTesting.run, the lines changed since a ref', () => {
  test(
    'mutates only the lines changed since the merge base, uncommitted ones too, and leaves git status as it was',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({'src/adult.test.ts': WEAK_TEST})
          yield* onFeature(root)
          const child = `${ADULT}\nexport function isChild(age: number) {\n  return age < 13\n}\n`
          yield* Files.writeText({path: `${root}/src/adult.ts`, text: child})
          yield* shell({root, script: ['git commit -q -am child']})
          yield* Files.writeText({
            path: `${root}/src/adult.ts`,
            text: `${child}\nexport function isSenior(age: number) {\n  return age >= 65\n}\n`,
          })
          yield* Files.writeText({
            path: `${root}/src/extra.ts`,
            text: 'export const a = 1\n',
          })
          const before = yield* shell({
            root,
            script: ['git status --porcelain'],
          })
          const {stdout} = yield* mutate({
            root,
            since: {ref: 'main', testEdits: 'whole-unit'},
          })
          expect(stdout).toContain('src/extra.ts: untested: ')
          const lines = survivorLines(stdout)
          expect(lines).toContain('6')
          expect(lines).toContain('10')
          expect(lines).not.toContain('2')
          const after = yield* shell({root, script: ['git status --porcelain']})
          expect(after).toBe(before)
        }),
      }),
    STRYKER
  )

  test(
    'reads every hunk of a file, whatever its path and its lines',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/age check.ts': ageCheck({middle: '', teen: 13}),
            'src/age check.test.ts': WEAK_TEST.replace(
              "'./adult'",
              "'./age check'"
            ),
          })
          yield* onFeature(root)
          yield* shell({root, script: ['git config diff.noprefix true']})
          yield* Files.writeText({
            path: `${root}/src/age check.ts`,
            text: ageCheck({
              middle:
                '\nexport function next(value: number) {\n  let n = value\n++ n\n  return n\n}\n',
              teen: 12,
            }),
          })
          const {stdout} = yield* mutate({
            root,
            since: {ref: 'main', testEdits: 'whole-unit'},
          })
          const lines = survivorLines(stdout)
          expect(lines).toContain('7')
          expect(lines).toContain('12')
          expect(lines).not.toContain('2')
        }),
      }),
    STRYKER
  )

  test('never mutates a test, a generated file or an ignored one', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json':
            '{"scripts": {"test": "bun test"}, "operator": {"mutate": {"ignore": ["src/legacy/**"]}}}',
        })
        yield* onFeature(root)
        yield* Effect.forEach(
          [
            'src/schemas.generated.ts',
            'src/generated/client.ts',
            'src/legacy/old.ts',
            'src/test/setup.test.ts',
            'docs/notes.md',
          ],
          path =>
            Files.writeText({
              path: `${root}/${path}`,
              text: 'export const a = 1\n',
            }),
          {discard: true, concurrency: 'unbounded'}
        )
        const {mutated, stdout} = yield* mutate({
          root,
          since: {ref: 'main', testEdits: 'whole-unit'},
        })
        expect(MutationTesting.passes(mutated)).toBe(true)
        expect(stdout).toBe('mutate: nothing to mutate (selection: focused).\n')
      }),
    }))

  test('a ref git does not know has no merge base', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        yield* onFeature(root)
        const error = yield* Effect.flip(
          mutate({root, since: {ref: 'nope', testEdits: 'whole-unit'}})
        )
        expect(error._tag).toBe('MutationTesting.NoMergeBase')
        expect(error.message).toStartWith("no merge base with 'nope': ")
      }),
    }))
})
