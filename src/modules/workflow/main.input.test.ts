import type {WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Cause, DateTime, Effect, Exit, Layer, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Git, Sha} from '../git/main.ts'
import {Workflow} from './main.ts'

const Input = Schema.Struct({})
const Result = Schema.Struct({ran: Schema.Int})

/** One Step keyed by `stepInput`, pushing to `calls` when it runs. */
function keyedBy(stepInput: unknown, calls: number[]) {
  return {
    name: 'keyed',
    summary: 'Runs one Step keyed by an input',
    input: Input,
    result: Result,
    run: Effect.fn('Keyed.run')(function* () {
      const workflow = yield* Workflow
      const ran = yield* workflow.step(
        {name: 'keyed', input: stepInput, success: Schema.Int, version: 1},
        Effect.sync(() => calls.push(1))
      )
      return {ran}
    }),
  } satisfies WorkflowDefinition<typeof Input, typeof Result>
}

const layer = Workflow.layerMemory.pipe(
  Layer.provide(
    Layer.mock(Git, {treeHash: () => Effect.succeed(Sha.make('a'.repeat(40)))})
  )
)

/** The defect a run with this Step input dies with, and the Steps that ran. */
async function defectOf(stepInput: unknown) {
  const calls: number[] = []
  const exit = await EffectTest.runLive({
    layer,
    effect: Effect.gen(function* () {
      const workflow = yield* Workflow
      const directory = yield* Files.tempFolder
      return yield* workflow
        .run({definition: keyedBy(stepInput, calls), input: {}})
        .pipe(Effect.provideService(Workflow.Directory, directory), Effect.exit)
    }),
  })
  const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
  return {message: defect instanceof Error ? defect.message : '', calls}
}

describe('Workflow.step input', () => {
  test.each([
    ['a Date', {at: DateTime.toDateUtc(DateTime.makeUnsafe(0))}],
    ['a Map', {seen: new Map([['a', 1]])}],
    ['a Set', {seen: new Set(['a'])}],
    ['a bigint', {size: 1n}],
    ['a function', {make: () => 1}],
  ])(
    'dies on %s, which JSON cannot hold, before the Step runs',
    async (_, stepInput) => {
      const {message, calls} = await defectOf(stepInput)

      expect(message).toContain('A Step input holds only plain JSON')
      expect(calls).toEqual([])
    }
  )

  test('runs on nested plain JSON with an undefined field', async () => {
    const {message, calls} = await defectOf({
      paths: ['a.ts'],
      base: undefined,
      nested: {count: 1, none: null},
    })

    expect({message, calls}).toEqual({message: '', calls: [1]})
  })
})
