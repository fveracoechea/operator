import type {WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Git, Sha} from '../git/main.ts'
import {Workflow} from './main.ts'

const Empty = Schema.Struct({})

const Words = Schema.Struct({first: Schema.String, second: Schema.String})

/** Two Steps, where the Workflow recovers from any failure of the second. */
const forgiving = {
  name: 'forgiving',
  summary: 'Falls back when its second Step fails',
  input: Empty,
  result: Words,
  run: Effect.fn('Forgiving.run')(function* () {
    const workflow = yield* Workflow
    const first = yield* workflow.step(
      {name: 'first', input: {}, success: Schema.String, version: 1},
      Effect.succeed('one')
    )
    const second = yield* workflow
      .step(
        {name: 'second', input: {}, success: Schema.String, version: 1},
        Effect.succeed('two')
      )
      .pipe(Effect.orElseSucceed(() => 'fallback'))
    return {first, second}
  }),
} satisfies WorkflowDefinition<typeof Empty, typeof Words>

const layer = Workflow.layerMemory.pipe(
  Layer.provide(
    Layer.mock(Git, {treeHash: () => Effect.succeed(Sha.make('a'.repeat(40)))})
  )
)

test('a Workflow that recovers from a failed Step cannot swallow the hand-off at that Step', async () =>
  EffectTest.run({
    layer,
    effect: Effect.gen(function* () {
      const folder = yield* Files.tempFolder
      const workflow = yield* Workflow
      const end = yield* workflow
        .run({definition: forgiving, input: {}})
        .pipe(
          Effect.provideService(Workflow.Directory, folder),
          Effect.provideService(Workflow.Steps, Option.some(['first'])),
          Effect.provideService(Workflow.HandOff, true)
        )
      expect(end).toMatchObject({_tag: 'HandedOff', step: 'second'})
      const finished = yield* Files.exists(`${end.folder}/result.json`)
      expect(finished).toBe(false)
    }),
  }))

/** One Step that gives `unrecorded` where a job finds no record of it. */
const lenient = {
  name: 'lenient',
  summary: 'Reads one Step, or says that no job recorded it',
  input: Empty,
  result: Schema.String,
  run: Effect.fn('Lenient.run')(function* () {
    const workflow = yield* Workflow
    return yield* workflow
      .step(
        {name: 'only', input: {}, success: Schema.String, version: 1},
        Effect.succeed('ran')
      )
      .pipe(Workflow.unrecorded(({step}) => `${step} unrecorded`))
  }),
} satisfies WorkflowDefinition<typeof Empty, typeof Schema.String>

describe('Workflow.unrecorded', () => {
  test('in a job that selects other Steps, a Step with no record gives the fallback', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const workflow = yield* Workflow
        const {result} = yield* workflow
          .run({definition: lenient, input: {}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, folder),
            Effect.provideService(Workflow.Steps, Option.some(['other']))
          )
        expect(result).toBe('only unrecorded')
      }),
    }))

  test('a strict run that selects no Step still fails on the missing record', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: lenient, input: {}})
          .pipe(
            Effect.provideService(Workflow.Directory, folder),
            Effect.provideService(Workflow.Records, 'strict'),
            Effect.flip
          )
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'only',
        })
      }),
    }))
})
