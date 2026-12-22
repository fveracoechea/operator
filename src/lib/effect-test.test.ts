import {describe, expect, test} from 'bun:test'
import {
  Cause,
  Clock,
  Console,
  Context,
  Effect,
  Fiber,
  Layer,
  Ref,
  Schema,
} from 'effect'
import {TestClock, TestConsole} from 'effect/testing'

import {EffectTest} from './effect-test.ts'

interface CounterShape {
  readonly next: Effect.Effect<number>
}

class Counter extends Context.Service<Counter, CounterShape>()(
  'operator/lib/effect-test.test/Counter'
) {}

const counterLayer = Layer.effect(
  Counter,
  Effect.gen(function* () {
    const count = yield* Ref.make(0)
    return {next: Ref.updateAndGet(count, total => total + 1)}
  })
)

interface StartedShape {
  readonly at: number
}

class Started extends Context.Service<Started, StartedShape>()(
  'operator/lib/effect-test.test/Started'
) {}

const startedLayer = Layer.effect(
  Started,
  Clock.currentTimeMillis.pipe(Effect.map(at => ({at})))
)

class Refused extends Schema.TaggedError<Refused>()('EffectTest.Refused', {
  reason: Schema.String,
}) {}

const sleepThenLog = Effect.gen(function* () {
  yield* Effect.sleep('1 hour')
  yield* Console.log('woke')
  return 'slept'
})

function failingExpect() {
  expect({sku: 'a-1'}).toEqual({sku: 'a-2'})
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error: unknown) {
    if (error instanceof Error) return error
    throw new TypeError(`expected an Error, got ${String(error)}`, {
      cause: error,
    })
  }
  throw new Error('expected a rejection')
}

describe('EffectTest.run', () => {
  test('a sleep ends when the test moves the clock', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const sleeping = yield* Effect.forkChild(sleepThenLog)
        yield* TestClock.adjust('1 hour')
        const slept = yield* Fiber.join(sleeping)
        const lines = yield* TestConsole.logLines
        expect(slept).toBe('slept')
        expect(lines).toEqual(['woke'])
      }),
    }))

  test('the clock starts at zero, for the Layer too', async () =>
    EffectTest.run({
      layer: startedLayer,
      effect: Effect.gen(function* () {
        const started = yield* Started
        const now = yield* Clock.currentTimeMillis
        expect(started.at).toBe(0)
        expect(now).toBe(0)
      }),
    }))

  test('each run builds the Layer fresh', async () => {
    const effect = Effect.gen(function* () {
      const counter = yield* Counter
      return yield* counter.next
    })
    expect(await EffectTest.run({layer: counterLayer, effect})).toBe(1)
    expect(await EffectTest.run({layer: counterLayer, effect})).toBe(1)
  })

  test('a finalizer runs before the run resolves', async () => {
    const closed: string[] = []
    await EffectTest.run({
      effect: Effect.addFinalizer(() =>
        Effect.sync(() => closed.push('closed'))
      ),
    })
    expect(closed).toEqual(['closed'])
  })

  test('a failed expect rejects with the error bun reports', async () => {
    const direct = await rejection(Promise.resolve().then(failingExpect))
    const error = await rejection(
      EffectTest.run({effect: Effect.sync(failingExpect)})
    )
    expect(direct.message).toContain('a-2')
    expect(error.message).toBe(direct.message)
  })

  test('a typed failure rejects with the failure itself', async () => {
    const error = await rejection(
      EffectTest.run({effect: new Refused({reason: 'sold out'})})
    )
    expect(error).toBeInstanceOf(Refused)
    expect(error).toMatchObject({
      _tag: 'EffectTest.Refused',
      reason: 'sold out',
    })
  })

  test('an interruption beside one failure rejects with that failure', async () => {
    const failed = Cause.fail(new Refused({reason: 'sold out'}))
    const cause = Cause.combine(failed, Cause.interrupt())
    const error = await rejection(
      EffectTest.run({effect: Effect.failCause(cause)})
    )
    expect(error).toBeInstanceOf(Refused)
  })

  test('a Layer that fails to build rejects with its failure, after its finalizers', async () => {
    const closed: string[] = []
    const failing = Layer.effect(
      Counter,
      Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => closed.push('closed'))
        )
        return yield* new Refused({reason: 'no shelf'})
      })
    )
    const error = await rejection(
      EffectTest.run({
        layer: failing,
        effect: Effect.gen(function* () {
          const counter = yield* Counter
          return yield* counter.next
        }),
      })
    )
    expect(error).toMatchObject({
      _tag: 'EffectTest.Refused',
      reason: 'no shelf',
    })
    expect(closed).toEqual(['closed'])
  })

  test('several failures reject with every one of them', async () => {
    const failed = Cause.fail(new Refused({reason: 'sold out'}))
    const cause = Cause.combine(failed, Cause.die(new Error('the shelf fell')))
    const error = await rejection(
      EffectTest.run({effect: Effect.failCause(cause)})
    )
    expect(error.message).toContain('EffectTest.Refused')
    expect(error.message).toContain('the shelf fell')
  })
})

describe('EffectTest.runLive', () => {
  test('time passes on its own', async () => {
    const now = await EffectTest.runLive({
      effect: Effect.sleep('1 millis').pipe(
        Effect.andThen(Clock.currentTimeMillis)
      ),
    })
    expect(now).toBeGreaterThan(0)
  })

  test('the Layer and the Scope are provided', async () => {
    const closed: string[] = []
    const count = await EffectTest.runLive({
      layer: counterLayer,
      effect: Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => closed.push('closed'))
        )
        const counter = yield* Counter
        return yield* counter.next
      }),
    })
    expect(count).toBe(1)
    expect(closed).toEqual(['closed'])
  })

  test('a typed failure rejects with the failure itself', async () => {
    const error = await rejection(
      EffectTest.runLive({effect: new Refused({reason: 'sold out'})})
    )
    expect(error).toBeInstanceOf(Refused)
  })
})
