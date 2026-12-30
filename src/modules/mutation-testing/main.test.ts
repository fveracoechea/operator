import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  ADULT,
  adultTest,
  BOTH_EDGES,
  consumer,
  mutate,
  shell,
  STRYKER,
  survivors,
  WEAK_TEST,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {MutationTesting} from './main.ts'

const {layer} = MutationTesting

const WEAK_SURVIVOR =
  'src/adult.ts:2: survived: ConditionalExpression: `age >= 18` to `true`'

/** Every file and folder under the root, so a test sees what a run wrote. */
const entries = Effect.fn('MutationTestingTest.entries')(function* (
  root: string
) {
  const listed = yield* shell({root, script: ['find . | sort']})
  return listed.split('\n')
})

describe('MutationTesting.run, named units', () => {
  test(
    'a unit whose tests catch every mutant passes',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
          })
          const {mutated, stdout} = yield* mutate({
            root,
            files: [`${root}/src/adult.ts`],
          })
          expect(mutated.failures).toEqual([])
          expect(MutationTesting.passes(mutated)).toBe(true)
          expect(stdout).toStartWith('mutate: no survivors in 1 unit (')
        }),
      }),
    STRYKER
  )

  test(
    'a pipe in the project does not stop the run',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(BOTH_EDGES),
          })
          yield* shell({root, script: ['mkfifo .env.secrets.local']})
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts'],
          })
          expect(mutated.failures).toEqual([])
          expect(stdout).toStartWith('mutate: no survivors in 1 unit (')
        }),
      }),
    STRYKER
  )

  test(
    'a deleted assertion leaves a survivor on its own line, in plain ASCII',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({'src/adult.test.ts': WEAK_TEST})
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts'],
          })
          expect(MutationTesting.passes(mutated)).toBe(false)
          expect(survivors(stdout)).toEqual([WEAK_SURVIVOR])
          expect(/^[\u0020-\u007E\n]*$/u.test(stdout)).toBe(true)
        }),
      }),
    STRYKER
  )

  test(
    'a test file stands for the unit beside it, named from the folder the caller runs in',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({'src/adult.test.ts': WEAK_TEST})
          const {stdout} = yield* mutate({
            root,
            cwd: `${root}/src`,
            files: ['adult.test.ts'],
          })
          expect(survivors(stdout)).toEqual([WEAK_SURVIVOR])
        }),
      }),
    STRYKER
  )

  test(
    'a path with glob characters mutates that file, not the files it matches',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult[.]check.ts': ADULT,
            'src/adult[.]check.test.ts': WEAK_TEST.replace(
              "'./adult'",
              "'./adult[.]check'"
            ),
          })
          const {stdout} = yield* mutate({
            root,
            files: ['src/adult[.]check.ts'],
          })
          expect(survivors(stdout)).toEqual([
            'src/adult[.]check.ts:2: survived: ConditionalExpression: `age >= 18` to `true`',
          ])
        }),
      }),
    STRYKER
  )

  test('a unit with no test beside it is listed, and runs no mutant', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const {mutated, stdout} = yield* mutate({root, files: ['src/adult.ts']})
        expect(MutationTesting.passes(mutated)).toBe(false)
        expect(stdout).toStartWith(
          'src/adult.ts: untested: No test sits beside this unit, so no mutant can be killed. Write `adult.test.ts` beside it.\n'
        )
        const found = yield* entries(root)
        expect(found).toEqual([
          '.',
          './package.json',
          './src',
          './src/adult.ts',
          './stryker.config.json',
        ])
      }),
    }))

  test(
    'survivors under the break score pass, and are still listed',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'package.json':
              '{"scripts": {"test": "bun test"}, "operator": {"mutate": {"break": 75}}}',
            'src/adult.test.ts': WEAK_TEST,
          })
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts'],
          })
          expect(MutationTesting.passes(mutated)).toBe(true)
          expect(survivors(stdout)).toHaveLength(1)
          expect(stdout).toContain('score 80.0 (break 75; selection: focused)')
        }),
      }),
    STRYKER
  )

  test('the last line names a skill topic that explains a survivor', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({})
        const {stdout} = yield* mutate({root, files: ['src/adult.ts']})
        const last = stdout.trimEnd().split('\n').at(-1) ?? ''
        const named =
          /`(?<skill>[\w-]+)` skill, topic `(?<topic>[\w.-]+)`/u.exec(
            last
          )?.groups
        expect(named).toEqual({
          skill: 'testing',
          topic: 'mutation-testing.md',
        })
        const topic = yield* Files.readText(
          `${PackageRoot.path}/skills/tooling/${named?.skill}/${named?.topic}`
        )
        expect(Option.getOrElse(topic, () => '')).toMatch(/^## .*surviv/imu)
      }),
    }))

  test('settings that do not decode fail with InvalidSettings', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'package.json': '{"operator": {"mutate": {"break": "all"}}}',
        })
        const error = yield* Effect.flip(
          mutate({root, files: ['src/adult.ts']})
        )
        expect(error._tag).toBe('Project.InvalidSettings')
        expect(error.message).toStartWith(
          'The operator.mutate settings are not valid: '
        )
      }),
    }))

  test(
    'tests that fail before any mutant runs leave the unit unfinished, naming the command to run',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': adultTest(['expect(isAdult(18)).toBe(false)']),
          })
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts'],
          })
          expect(mutated.failures).toEqual([
            "the tests beside src/adult.ts fail before any mutant runs. Run `bun run test --bail 'src/adult.test.ts'`, and make them pass first.",
          ])
          expect(stdout).toBe('')
        }),
      }),
    STRYKER
  )

  test(
    'a unit that cannot run does not stop the others, which still report',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({
            'src/adult.test.ts': WEAK_TEST,
            'src/minor.ts': ADULT,
            'src/minor.test.ts': adultTest([
              'expect(isAdult(18)).toBe(false)',
            ]).replace("'./adult'", "'./minor'"),
            'src/extra.ts': 'export const a = 1\n',
          })
          const {mutated, stdout} = yield* mutate({
            root,
            files: ['src/adult.ts', 'src/minor.ts', 'src/extra.ts'],
          })
          expect(stdout).toContain('src/extra.ts: untested: ')
          expect(survivors(stdout)).toEqual([WEAK_SURVIVOR])
          expect(stdout).toContain('1 survivor in 2 units')
          expect(mutated.failures).toHaveLength(1)
          expect(mutated.failures[0]).toStartWith(
            'the tests beside src/minor.ts fail'
          )
        }),
      }),
    STRYKER
  )

  test('a path that Stryker cannot match as a glob is a unit that cannot run', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({
          'src/a{b,c}.ts': ADULT,
          'src/a{b,c}.test.ts': adultTest([]),
        })
        const {mutated, stdout} = yield* mutate({
          root,
          files: ['src/a{b,c}.ts'],
        })
        expect(mutated.failures).toEqual([
          'Stryker cannot match the path src/a{b,c}.ts as a glob. Rename it, or add it to `ignore`.',
        ])
        expect(stdout).toBe('')
      }),
    }))

  test('a named file it never mutates fails, saying why', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* consumer({'src/schemas.generated.ts': ''})
        const errors = yield* Effect.forEach(
          ['src/schemas.generated.ts', 'src/gone.ts', 'src/lonely.test.ts'],
          file => Effect.flip(mutate({root, files: [file]})),
          {concurrency: 'unbounded'}
        )
        expect(errors.map(error => error.message)).toEqual([
          "operator mutate never mutates 'src/schemas.generated.ts': it is generated.",
          "no file 'src/gone.ts' in the project",
          "no file 'src/lonely.test.ts' in the project",
        ])
      }),
    }))
})
