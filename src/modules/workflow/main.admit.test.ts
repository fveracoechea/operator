import type {RunnerConfig, WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Context, Effect, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Workflow} from './main.ts'

const Input = Schema.Struct({word: Schema.String})
type Input = typeof Input.Type
const Result = Schema.Struct({upper: Schema.String, lower: Schema.String})

/**
 * Two Steps with the same input and result Schema, so only the key tells their
 * records apart.
 */
function pair(calls: string[]) {
  return {
    name: 'pair',
    summary: 'Shouts and whispers a word',
    input: Input,
    result: Result,
    run: Effect.fn('Pair.run')(function* (input: Input) {
      const workflow = yield* Workflow
      const upper = yield* workflow.step(
        {name: 'upper', input, success: Schema.String, version: 1},
        Effect.sync(() => {
          calls.push('upper')
          return input.word.toUpperCase()
        })
      )
      const lower = yield* workflow.step(
        {name: 'lower', input, success: Schema.String, version: 1},
        Effect.sync(() => {
          calls.push('lower')
          return input.word.toLowerCase()
        })
      )
      return {upper, lower}
    }),
  } satisfies WorkflowDefinition<typeof Input, typeof Result>
}

/** A git repo with one commit of `a.ts`, the same tree in every repo. */
const repo = Effect.fn('WorkflowAdmitTest.repo')(function* () {
  const cwd = yield* Files.tempFolder
  const result = yield* Subprocess.run({
    cmd: [
      'bash',
      '-ec',
      [
        'git init -q -b main',
        'git config user.email test@example.com',
        'git config user.name Test',
        "printf 'const a = 1\\n' > a.ts",
        'git add -A',
        'git commit -q -m init',
      ].join('\n'),
    ],
    cwd,
  })
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return cwd
})

const Stored = Schema.fromJsonString(
  Schema.Struct({
    key: Schema.String,
    parts: Schema.Struct({step: Schema.String}),
  })
)

function recordsOf(folder: string) {
  return `${folder}/.operator/step-records`
}

/** The text of each record file in a project, by its Step's name. */
const recordsByStep = Effect.fn('WorkflowAdmitTest.recordsByStep')(function* (
  folder: string
) {
  const names = yield* Files.glob({cwd: recordsOf(folder), pattern: '*.json'})
  const stored = yield* Effect.forEach(
    names,
    Effect.fnUntraced(function* (name) {
      const read = yield* Files.readText(`${recordsOf(folder)}/${name}`)
      const text = Option.getOrThrow(read)
      const {parts} = yield* Schema.decodeEffect(Stored)(text)
      return [parts.step, {name, text}] as const
    }),
    {concurrency: 1}
  )
  return new Map(stored)
})

/**
 * The runner flags of a run on `word` that admits the `upper` records in
 * `from`.
 */
function admitting(from: string, records: 'resume' | 'strict') {
  return {
    input: Option.some({word: 'Hi'}),
    profile: 'local',
    modelSource: Option.none(),
    records,
    steps: [],
    handOff: false,
    shard: Option.none(),
    admit: Option.some({step: 'upper', from}),
    runId: Option.none(),
    continue: Option.none(),
  } satisfies RunnerConfig<Input>
}

describe('Workflow.step, a record under another Step’s key', () => {
  test('a record file that holds another Step’s record is a miss, so the Step runs', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const folder = yield* repo()
        const workflow = yield* Workflow
        const definition = pair(calls)
        const run = workflow
          .run({definition, input: {word: 'Hi'}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, folder)
          )
        yield* run
        const stored = yield* recordsByStep(folder)
        yield* Files.writeText({
          path: `${recordsOf(folder)}/${stored.get('upper')?.name}`,
          text: stored.get('lower')?.text ?? '',
        })
        const again = yield* run
        expect(again.result).toEqual({upper: 'HI', lower: 'hi'})
        expect(calls).toEqual(['upper', 'lower', 'upper'])
      }),
    })
  })
})

/**
 * The records folder of a project that ran both Steps, which then holds a
 * changed `upper` record under the `lower` record's file name, a `lower`
 * record with a forged result, and a file that is no record.
 */
const untrusted = Effect.fn('WorkflowAdmitTest.untrusted')(function* () {
  const shard = yield* repo()
  const workflow = yield* Workflow
  yield* workflow
    .run({definition: pair([]), input: {word: 'Hi'}})
    .pipe(Effect.provideService(Workflow.Directory, shard))
  const stored = yield* recordsByStep(shard)
  const upper = stored.get('upper')
  const lower = stored.get('lower')
  const from = recordsOf(shard)
  yield* Files.remove(`${from}/${upper?.name}`)
  yield* Files.writeText({
    path: `${from}/${lower?.name}`,
    text: (upper?.text ?? '').replace('"HI"', '"SHARD"'),
  })
  yield* Files.writeText({
    path: `${from}/forged.json`,
    text: (lower?.text ?? '').replace('"hi"', '"forged"'),
  })
  yield* Files.writeText({path: `${from}/broken.json`, text: '{"key": 1}'})
  return {from, upper: upper?.name, lower: lower?.name}
})

describe('Workflow.start with an admission', () => {
  test('only the named Step’s records are taken, each under the key its parts hash to, so a strict run misses every other Step', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const {from, upper} = yield* untrusted()
        const folder = yield* repo()
        const workflow = yield* Workflow
        const error = yield* workflow
          .start({
            definition: pair(calls),
            runner: admitting(from, 'strict'),
            fromFlags: {},
          })
          .pipe(Effect.provideService(Workflow.Directory, folder), Effect.flip)
        const names = yield* Files.glob({
          cwd: recordsOf(folder),
          pattern: '*',
        })
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'lower',
        })
        expect(names).toEqual([upper ?? ''])
        expect(calls).toEqual([])
      }),
    })
  })

  test('the admitted record replays, and the Step whose forged record was left out runs', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const {from} = yield* untrusted()
        const folder = yield* repo()
        const workflow = yield* Workflow
        const run = yield* workflow
          .start({
            definition: pair(calls),
            runner: admitting(from, 'resume'),
            fromFlags: {},
          })
          .pipe(Effect.provideService(Workflow.Directory, folder))
        expect(Option.getOrThrow(run).result).toEqual({
          upper: 'SHARD',
          lower: 'hi',
        })
        expect(calls).toEqual(['lower'])
      }),
    })
  })

  test('a folder that does not exist admits nothing', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const folder = yield* repo()
        const workflow = yield* Workflow
        const run = yield* workflow
          .start({
            definition: pair(calls),
            runner: admitting(`${folder}/none`, 'resume'),
            fromFlags: {},
          })
          .pipe(Effect.provideService(Workflow.Directory, folder))
        expect(Option.getOrThrow(run).result).toEqual({
          upper: 'HI',
          lower: 'hi',
        })
        expect(calls).toEqual(['upper', 'lower'])
      }),
    })
  })
})

describe('Workflow.start with a hand-off', () => {
  test('ends with none once the selected Step ran, and the later job ends with the result', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const folder = yield* repo()
        const workflow = yield* Workflow
        function job(steps: readonly string[], handOff: boolean) {
          return workflow
            .start({
              definition: pair(calls),
              runner: {
                ...admitting(folder, 'resume'),
                admit: Option.none(),
                steps,
                handOff,
              },
              fromFlags: {},
            })
            .pipe(Effect.provideService(Workflow.Directory, folder))
        }
        const handed = yield* job(['upper'], true)
        const later = yield* job(['lower'], false)
        expect(handed).toEqual(Option.none())
        expect(Option.getOrThrow(later).result).toEqual({
          upper: 'HI',
          lower: 'hi',
        })
        expect(calls).toEqual(['upper', 'lower'])
      }),
    })
  })
})

/**
 * The Workflow of a job that holds the records key, which a run provides to
 * its Steps, where the test's own Workflow is a mutation shard's, with none.
 */
const trusted = Effect.fn('WorkflowAdmitTest.trusted')(function* () {
  const context = yield* Workflow.layer.pipe(
    Layer.fresh,
    Layer.build,
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({OPERATOR_RECORDS_KEY: 'k'.repeat(64)})
    )
  )
  return Context.get(context, Workflow)
})

describe('Workflow.start under a records key', () => {
  test('an admitted record of the named Step is signed on its way in, and a forged record of another Step stays out', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const {from, upper} = yield* untrusted()
        const folder = yield* repo()
        const workflow = yield* trusted()
        const error = yield* workflow
          .start({
            definition: pair(calls),
            runner: admitting(from, 'strict'),
            fromFlags: {},
          })
          .pipe(
            Effect.provideService(Workflow, workflow),
            Effect.provideService(Workflow.Directory, folder),
            Effect.flip
          )
        const admitted = yield* recordsByStep(folder)
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'lower',
        })
        expect([...admitted.keys()]).toEqual(['upper'])
        expect(admitted.get('upper')?.name).toBe(upper ?? '')
        expect(admitted.get('upper')?.text).toContain('"signature"')
        expect(calls).toEqual([])
      }),
    })
  })

  test('the admitted record replays under the key', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const {from} = yield* untrusted()
        const folder = yield* repo()
        const workflow = yield* trusted()
        const run = yield* workflow
          .start({
            definition: pair(calls),
            runner: admitting(from, 'resume'),
            fromFlags: {},
          })
          .pipe(
            Effect.provideService(Workflow, workflow),
            Effect.provideService(Workflow.Directory, folder)
          )
        expect(Option.getOrThrow(run).result).toEqual({
          upper: 'SHARD',
          lower: 'hi',
        })
        expect(calls).toEqual(['lower'])
      }),
    })
  })

  test('a forged record under its Step’s own file name replays with no key, and is a miss under the key, so the Step runs', async () => {
    const calls: string[] = []
    await EffectTest.runLive({
      layer: Workflow.layer,
      effect: Effect.gen(function* () {
        const {from, lower} = yield* untrusted()
        const read = yield* Files.readText(`${from}/forged.json`)
        const forged = Option.getOrThrow(read)
        const open = yield* repo()
        const closed = yield* repo()
        yield* Effect.forEach(
          [open, closed],
          folder =>
            Files.writeText({
              path: `${recordsOf(folder)}/${lower}`,
              text: forged,
            }),
          {concurrency: 1}
        )
        const unkeyed = yield* Workflow
        const keyed = yield* trusted()
        const fooled = yield* unkeyed
          .run({definition: pair([]), input: {word: 'Hi'}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, open)
          )
        const held = yield* keyed
          .run({definition: pair(calls), input: {word: 'Hi'}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow, keyed),
            Effect.provideService(Workflow.Directory, closed)
          )
        expect(fooled.result).toEqual({upper: 'HI', lower: 'forged'})
        expect(held.result).toEqual({upper: 'HI', lower: 'hi'})
        expect(calls).toEqual(['upper', 'lower'])
      }),
    })
  })
})
