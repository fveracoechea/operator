import type {WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Deferred, Effect, Fiber, Layer, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Git, Sha} from '../git/main.ts'
import {Workflow} from './main.ts'
import {StepRecords} from './step-records/main.ts'

const TREE_A = Sha.make('a'.repeat(40))

const Empty = Schema.Struct({})

const Count = Schema.Struct({count: Schema.Int})

/** One Step that starts, signals it, and never finishes. */
function stuckStep(started: Deferred.Deferred<void>) {
  return {
    name: 'one',
    summary: 'Runs one Step',
    input: Empty,
    result: Count,
    run: Effect.fn('One.run')(function* () {
      const workflow = yield* Workflow
      return yield* workflow.step(
        {name: 'only', input: {}, success: Count, version: 1},
        Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never))
      )
    }),
  } satisfies WorkflowDefinition<typeof Empty, typeof Count>
}

function takesSha(sha: Sha) {
  return sha
}

describe('Workflow.step, interrupted', () => {
  test('a Step interrupted before it finishes writes nothing to the store', async () => {
    const writes: unknown[] = []
    const layer = Workflow.layerNoDeps.pipe(
      Layer.provide([
        Layer.mock(StepRecords, {
          read: () => Effect.succeedNone,
          write: record =>
            Effect.sync(() => {
              writes.push(record)
            }),
        }),
        Layer.mock(Git, {treeHash: () => Effect.succeed(TREE_A)}),
      ])
    )
    await EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const workflow = yield* Workflow
        const started = yield* Deferred.make<void>()
        const fiber = yield* Effect.forkChild(
          workflow
            .run({
              definition: stuckStep(started),
              input: {},
            })
            .pipe(Effect.provideService(Workflow.Directory, folder))
        )
        yield* Deferred.await(started)
        yield* Fiber.interrupt(fiber)
        expect(writes).toEqual([])
      }),
    })
  })
})

describe('Sha', () => {
  test('a git object name is a Sha, never a plain string', () => {
    const hex = 'ab'.repeat(20)
    // @ts-expect-error a plain string is not a Sha
    takesSha(hex)
    expect(takesSha(Sha.make(hex))).toBe(Sha.make(hex))
    expect(() => Sha.make('main')).toThrow()
  })
})
