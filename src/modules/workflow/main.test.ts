import type {WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Deferred, Effect, Fiber, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Git, Sha} from '../git/main.ts'
import {RunId, StepRecordKey, Workflow} from './main.ts'

const TREE_A = Sha.make('a'.repeat(40))
const TREE_B = Sha.make('b'.repeat(40))

/** What the fake checkout holds and which Step bodies ran, per test. */
interface Probe {
  tree: Sha
  readonly calls: string[]
}

function newProbe(): Probe {
  return {tree: TREE_A, calls: []}
}

function ran(probe: Probe, name: string) {
  return Effect.sync(() => {
    probe.calls.push(name)
  })
}

const Input = Schema.Struct({word: Schema.String})
type Input = typeof Input.Type

const Result = Schema.Struct({length: Schema.Int, shout: Schema.String})

interface DemoInput {
  readonly probe: Probe
  readonly version?: number
}

/** Two Steps over one word, each recording that its body ran. */
function demo(input: DemoInput) {
  const {probe, version = 1} = input
  return {
    name: 'demo',
    summary: 'Measures and shouts a word',
    input: Input,
    result: Result,
    run: Effect.fn('Demo.run')(function* (word: Input) {
      const workflow = yield* Workflow
      const length = yield* workflow.step(
        {name: 'length', input: word, success: Schema.Int, version},
        ran(probe, 'length').pipe(Effect.as(word.word.length))
      )
      const shout = yield* workflow.step(
        {name: 'shout', input: word, success: Schema.String, version},
        ran(probe, 'shout').pipe(Effect.as(word.word.toUpperCase()))
      )
      return {length, shout}
    }),
  } satisfies WorkflowDefinition<typeof Input, typeof Result>
}

const Empty = Schema.Struct({})

const Count = Schema.Struct({count: Schema.Int})

interface OneStepInput<S extends Schema.Top> {
  readonly success: S
  readonly body: Effect.Effect<S['Type'], string>
}

/** One Step whose result Schema and body each test picks. */
function oneStep<S extends Schema.Codec<unknown, unknown>>(
  input: OneStepInput<S>
) {
  const {success, body} = input
  return {
    name: 'one',
    summary: 'Runs one Step',
    input: Empty,
    result: success,
    run: Effect.fn('One.run')(function* () {
      const workflow = yield* Workflow
      return yield* workflow.step(
        {name: 'only', input: {}, success, version: 1},
        body
      )
    }),
  } satisfies WorkflowDefinition<typeof Empty, S>
}

function memoryLayer(probe: Probe) {
  return Workflow.layerMemory.pipe(
    Layer.provide(
      Layer.mock(Git, {treeHash: () => Effect.sync(() => probe.tree)})
    )
  )
}

/** Runs a test in a fresh project folder, with in-memory Step Records. */
async function inFolder<A, E>(
  probe: Probe,
  body: (folder: string) => Effect.Effect<A, E, Workflow>
) {
  return EffectTest.run({
    layer: memoryLayer(probe),
    effect: Effect.gen(function* () {
      const folder = yield* Files.tempFolder
      return yield* body(folder).pipe(
        Effect.provideService(Workflow.Directory, folder)
      )
    }),
  })
}

describe('Workflow.step replay', () => {
  test('a first run writes records and a second replays them', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const definition = demo({probe})
        const first = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(Effect.map(Workflow.finished))
        const second = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(Effect.map(Workflow.finished))
        expect(first.result).toEqual({length: 2, shout: 'HI'})
        expect(second.result).toEqual(first.result)
        expect(probe.calls).toEqual(['length', 'shout'])
      })
    )
  })

  test('a different input, Step version or checkout tree misses', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        yield* workflow.run({definition: demo({probe}), input: {word: 'hi'}})
        yield* workflow.run({definition: demo({probe}), input: {word: 'yo'}})
        yield* workflow.run({
          definition: demo({probe, version: 2}),
          input: {word: 'hi'},
        })
        probe.tree = TREE_B
        yield* workflow.run({definition: demo({probe}), input: {word: 'hi'}})
        expect(probe.calls.filter(name => name === 'length')).toHaveLength(4)
      })
    )
  })

  test('strict fails on a miss and runs no Step body', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: demo({probe}), input: {word: 'hi'}})
          .pipe(Effect.provideService(Workflow.Records, 'strict'), Effect.flip)
        expect(error._tag).toBe('Workflow.StepRecordMissing')
        expect(error).toMatchObject({workflow: 'demo', step: 'length'})
        expect(probe.calls).toEqual([])
      })
    )
  })

  test('strict replays a run that resume recorded', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const definition = demo({probe})
        yield* workflow.run({definition, input: {word: 'hi'}})
        const replayed = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Records, 'strict')
          )
        expect(replayed.result).toEqual({length: 2, shout: 'HI'})
        expect(probe.calls).toEqual(['length', 'shout'])
      })
    )
  })

  test('fresh ignores records and writes new ones', async () => {
    const probe = newProbe()
    let count = 0
    const definition = oneStep({
      success: Count,
      body: Effect.sync(() => ({count: ++count})),
    })
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        yield* workflow.run({definition, input: {}})
        const fresh = yield* workflow
          .run({definition, input: {}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Records, 'fresh')
          )
        const resumed = yield* workflow
          .run({definition, input: {}})
          .pipe(Effect.map(Workflow.finished))
        expect(fresh.result).toEqual({count: 2})
        expect(resumed.result).toEqual({count: 2})
      })
    )
  })

  test('a record that no longer decodes is a miss', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        yield* workflow.run({
          definition: oneStep({
            success: Count,
            body: Effect.succeed({count: 1}),
          }),
          input: {},
        })
        const renamed = Schema.Struct({total: Schema.Int})
        const rerun = yield* workflow
          .run({
            definition: oneStep({
              success: renamed,
              body: Effect.succeed({total: 7}),
            }),
            input: {},
          })
          .pipe(Effect.map(Workflow.finished))
        expect(rerun.result).toEqual({total: 7})
      })
    )
  })

  test('a failed Step writes no record', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const failed = yield* workflow
          .run({
            definition: oneStep({success: Count, body: Effect.fail('broke')}),
            input: {},
          })
          .pipe(Effect.flip)
        const error = yield* workflow
          .run({
            definition: oneStep({
              success: Count,
              body: Effect.succeed({count: 1}),
            }),
            input: {},
          })
          .pipe(Effect.provideService(Workflow.Records, 'strict'), Effect.flip)
        expect(failed).toBe('broke')
        expect(error).toMatchObject({_tag: 'Workflow.StepRecordMissing'})
      })
    )
  })

  test('a Step interrupted before it finishes leaves no record', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const started = yield* Deferred.make<void>()
        const fiber = yield* Effect.forkChild(
          workflow.run({
            definition: oneStep({
              success: Count,
              body: Deferred.succeed(started, undefined).pipe(
                Effect.andThen(Effect.never)
              ),
            }),
            input: {},
          })
        )
        yield* Deferred.await(started)
        yield* Fiber.interrupt(fiber)
        const error = yield* workflow
          .run({
            definition: oneStep({
              success: Count,
              body: Effect.succeed({count: 1}),
            }),
            input: {},
          })
          .pipe(Effect.provideService(Workflow.Records, 'strict'), Effect.flip)
        expect(error).toMatchObject({_tag: 'Workflow.StepRecordMissing'})
      })
    )
  })

  test('a Step left out of the selected Steps replays strictly', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const definition = demo({probe})
        const error = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(
            Effect.provideService(Workflow.Steps, Option.some(['shout'])),
            Effect.flip
          )
        expect(error).toMatchObject({step: 'length'})
        yield* workflow.run({definition, input: {word: 'hi'}})
        yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(
            Effect.provideService(Workflow.Steps, Option.some(['shout'])),
            Effect.provideService(Workflow.Records, 'fresh')
          )
        expect(probe.calls).toEqual(['length', 'shout', 'shout'])
      })
    )
  })

  test('a hand-off ends the run at the first unselected Step with no record, once a selected Step ran', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const definition = demo({probe})
        const handed = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(
            Effect.provideService(Workflow.Steps, Option.some(['length'])),
            Effect.provideService(Workflow.HandOff, true)
          )
        expect(handed).toMatchObject({
          _tag: 'HandedOff',
          workflow: 'demo',
          step: 'shout',
        })
        const done = yield* workflow
          .run({definition, input: {word: 'hi'}})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Steps, Option.some(['shout']))
          )
        expect(done.result).toEqual({length: 2, shout: 'HI'})
        expect(probe.calls).toEqual(['length', 'shout'])
      })
    )
  })

  test('a hand-off before any selected Step ran is still a missing record', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: demo({probe}), input: {word: 'hi'}})
          .pipe(
            Effect.provideService(Workflow.Steps, Option.some(['shout'])),
            Effect.provideService(Workflow.HandOff, true),
            Effect.flip
          )
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'length',
        })
        expect(probe.calls).toEqual([])
      })
    )
  })

  test('without a hand-off a selection still fails on a later missing record', async () => {
    const probe = newProbe()
    await inFolder(probe, () =>
      Effect.gen(function* () {
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: demo({probe}), input: {word: 'hi'}})
          .pipe(
            Effect.provideService(Workflow.Steps, Option.some(['length'])),
            Effect.flip
          )
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'shout',
        })
      })
    )
  })
})

function takesRunId(runId: RunId) {
  return runId
}

function takesKey(key: StepRecordKey) {
  return key
}

describe('Workflow brands', () => {
  test('a plain string is not a run id', () => {
    // @ts-expect-error a plain string is not a RunId
    takesRunId('r1')
    expect(takesRunId(RunId.make('r1'))).toBe(RunId.make('r1'))
    expect(() => RunId.make('../escape')).toThrow()
  })

  test('a Step Record key is a sha256, never a plain string', () => {
    const hex = 'ab'.repeat(32)
    // @ts-expect-error a plain string is not a StepRecordKey
    takesKey(hex)
    expect(takesKey(StepRecordKey.make(hex))).toBe(StepRecordKey.make(hex))
    expect(() => StepRecordKey.make('../escape')).toThrow()
  })
})
