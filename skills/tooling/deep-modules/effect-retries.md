# Bound Effect retries and prove interruption

Use the [Effect conventions](effect.md) for service and Layer setup.
In Operator, start with `repos/effect/LLMS.md` and the source at the installed pin (ADR-0019).
Use Effect to coordinate and Bun for real I/O at the adapter boundary (ADR-0014).

## Retry only replay-safe work on transient failures, within the owning module

Keep the classification, delay and budget with the operation that owns the policy. Here `Publisher` retries unavailability and a lost response, but returns a permanent rejection immediately. `times: 2` allows two retries after the first attempt, for at most three attempts. This bounds the attempt count; it does not put a deadline on an individual send.

A lost response is ambiguous: the receiver may already have committed the write. Replay is safe here because each attempt sends the same key for the same logical publication, and the receiver atomically checks and records that key with the write. In a real receiver, verify that this guarantee holds across concurrent requests and for the entire replay window. A timeout alone gives no such guarantee.

## Acquire and release each resource in the scope that owns it

Register the finalizer with `Effect.acquireRelease` at acquisition. The Layer owns the shared connection. Each call to `publish` opens an upload in its own `Effect.scoped` operation, outside the retry loop, so retries reuse that upload. Interrupting the caller stops its send and closes its upload, while another upload can finish on the same connection. Use an interruptible adapter for in-flight I/O (for example, forward Effect's abort signal to `fetch`); interruption cannot undo an already committed remote write.

## Fork before moving virtual time, signal progress, and wait for the outcome

Fork the operation so the test can advance its `TestClock` while the retry waits. Use a causal signal from the behavior under test: here each send enqueues its key before waiting on a `Deferred` that the test releases. The queue proves the send started; the `Ref` records attempts for assertions and never controls progress. Join or interrupt the relevant fibers before final assertions on the result, writes and cleanup. Reserve `EffectTest.runLive` for real process or wall-clock behavior.

## Run the complete example and verify the assertions catch a break

In Operator, copy this block into `src/modules/retry-example/main.test.ts` and run `bun run test src/modules/retry-example/main.test.ts`. <!-- runner-ok: runnable example pinned to Operator's Bun test harness -->
It uses Bun, the pinned `effect` package, and `src/lib/effect-test.ts`; the receiver and all of its test data are included below.

To check the tests, temporarily change `times: 2` to `times: 3`: the exhausted case reaches the fourth reply and unexpectedly writes `report`. Move the receive-side commit above `Queue.offer` to see the recovery and interruption tests catch an early write. Restore both changes. See `unit-testing` for more on checking that a test can fail.

```ts
import {expect, test} from 'bun:test'
import {
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Ref,
  Schedule,
  Schema,
} from 'effect'
import {TestClock} from 'effect/testing'

import {EffectTest} from '../../lib/effect-test.ts'

class Transient extends Schema.TaggedError<Transient>()(
  'Publisher.Transient',
  {}
) {}
class Rejected extends Schema.TaggedError<Rejected>()(
  'Publisher.Rejected',
  {}
) {}

interface PublishInput {
  readonly key: string
}

interface Connection {
  readonly close: Effect.Effect<void>
  readonly open: (input: PublishInput) => Effect.Effect<{
    readonly close: Effect.Effect<void>
    readonly send: Effect.Effect<string, Transient | Rejected>
  }>
}

class Receiver extends Context.Service<
  Receiver,
  {
    readonly connect: Effect.Effect<Connection>
  }
>()('example/modules/publisher/Receiver') {}

interface PublisherShape {
  readonly publish: (
    input: PublishInput
  ) => Effect.Effect<string, Transient | Rejected>
}

class Publisher extends Context.Service<Publisher, PublisherShape>()(
  'example/modules/publisher/Publisher'
) {
  static readonly layerNoDeps = Layer.effect(
    this,
    Effect.gen(function* () {
      const receiver = yield* Receiver
      const connection = yield* Effect.acquireRelease(
        receiver.connect,
        value => value.close
      )
      const publish = Effect.fn('Publisher.publish')(function* (
        input: PublishInput
      ) {
        const upload = yield* Effect.acquireRelease(
          connection.open(input),
          value => value.close
        )
        return yield* upload.send.pipe(
          Effect.retry({
            schedule: Schedule.spaced('1 second'),
            times: 2,
            while: error => error._tag === 'Publisher.Transient',
          })
        )
      }, Effect.scoped)
      return {publish} satisfies PublisherShape
    })
  )
}

type Reply = 'unavailable' | 'lost-response' | 'rejected' | 'ok'

interface ProbeShape {
  readonly started: Queue.Queue<string>
  readonly release: Deferred.Deferred<void>
  readonly attempts: Ref.Ref<readonly string[]>
  readonly writes: readonly string[]
  readonly closed: readonly string[]
}

class Probe extends Context.Service<Probe, ProbeShape>()('example/Probe') {}

interface Scenario {
  readonly replies: readonly Reply[]
  readonly check: Effect.Effect<void, unknown, Publisher | Probe>
}

async function runScenario({replies, check}: Scenario) {
  const closed: string[] = []
  const receiver = Layer.effectContext(
    Effect.gen(function* () {
      const started = yield* Queue.unbounded<string>()
      const release = yield* Deferred.make<void>()
      const attempts = yield* Ref.make<readonly string[]>([])
      const writes: string[] = []
      const script = [...replies]
      const close = (name: string) =>
        Effect.sync(() => {
          closed.push(name)
        })
      const open = ({key}: PublishInput) => {
        const send = Effect.gen(function* () {
          yield* Ref.update(attempts, keys => [...keys, key])
          yield* Queue.offer(started, key)
          yield* Deferred.await(release)
          const reply = script.shift() ?? 'ok'
          if (reply === 'unavailable') return yield* new Transient()
          if (reply === 'rejected') return yield* new Rejected()

          yield* Effect.sync(() => {
            if (!writes.includes(key)) writes.push(key)
          })
          if (reply === 'lost-response') return yield* new Transient()
          return key
        })
        return Effect.succeed({send, close: close(key)})
      }
      const connect = Effect.succeed({open, close: close('connection')})
      return Context.make(Receiver, {connect}).pipe(
        Context.add(Probe, {started, release, attempts, writes, closed})
      )
    })
  )

  await EffectTest.run({
    layer: Publisher.layerNoDeps.pipe(Layer.provideMerge(receiver)),
    effect: check,
  })
  expect(closed.at(-1)).toBe('connection')
}

test('recovers from unavailability and a lost reply with one committed write', () =>
  runScenario({
    replies: ['unavailable', 'lost-response', 'ok'],
    check: Effect.gen(function* () {
      const publisher = yield* Publisher
      const probe = yield* Probe
      const fiber = yield* Effect.forkChild(publisher.publish({key: 'report'}))

      expect(yield* Queue.take(probe.started)).toBe('report')
      expect(probe.writes).toEqual([])
      yield* Deferred.succeed(probe.release, undefined)
      yield* TestClock.adjust('500 millis')
      expect(yield* Ref.get(probe.attempts)).toEqual(['report'])
      expect(probe.writes).toEqual([])
      yield* TestClock.adjust('1 second')
      expect(probe.writes).toEqual(['report'])
      yield* TestClock.adjust('1 second')

      expect(yield* Fiber.join(fiber)).toBe('report')
      expect(yield* Ref.get(probe.attempts)).toEqual([
        'report',
        'report',
        'report',
      ])
      expect(probe.writes).toEqual(['report'])
      expect(probe.closed).toEqual(['report'])
    }),
  }))

test('returns the last transient failure before a fourth attempt could write', () =>
  runScenario({
    replies: ['unavailable', 'unavailable', 'unavailable', 'ok'],
    check: Effect.gen(function* () {
      const publisher = yield* Publisher
      const probe = yield* Probe
      const fiber = yield* publisher
        .publish({key: 'report'})
        .pipe(Effect.result, Effect.forkChild)

      yield* Queue.take(probe.started)
      yield* Deferred.succeed(probe.release, undefined)
      yield* TestClock.adjust('4 seconds')

      const result = yield* Fiber.join(fiber)
      expect(probe.writes).toEqual([])
      expect(result).toMatchObject({
        _tag: 'Failure',
        failure: {_tag: 'Publisher.Transient'},
      })
      expect(yield* Ref.get(probe.attempts)).toEqual([
        'report',
        'report',
        'report',
      ])
      expect(probe.closed).toEqual(['report'])
    }),
  }))

test('returns a permanent rejection without using the retry budget', () =>
  runScenario({
    replies: ['rejected', 'ok'],
    check: Effect.gen(function* () {
      const publisher = yield* Publisher
      const probe = yield* Probe
      const fiber = yield* publisher
        .publish({key: 'report'})
        .pipe(Effect.result, Effect.forkChild)

      yield* Queue.take(probe.started)
      yield* Deferred.succeed(probe.release, undefined)
      const result = yield* Fiber.join(fiber)
      expect(result).toMatchObject({
        _tag: 'Failure',
        failure: {_tag: 'Publisher.Rejected'},
      })
      expect(yield* Ref.get(probe.attempts)).toEqual(['report'])
      expect(probe.writes).toEqual([])
      expect(probe.closed).toEqual(['report'])
    }),
  }))

test('interrupts one upload while another upload on the shared connection completes', () =>
  runScenario({
    replies: [],
    check: Effect.gen(function* () {
      const publisher = yield* Publisher
      const probe = yield* Probe
      const canceled = yield* Effect.forkChild(
        publisher.publish({key: 'cancel'})
      )
      expect(yield* Queue.take(probe.started)).toBe('cancel')
      const sibling = yield* Effect.forkChild(publisher.publish({key: 'keep'}))
      expect(yield* Queue.take(probe.started)).toBe('keep')

      yield* Fiber.interrupt(canceled)
      const exit = yield* Fiber.await(canceled)
      expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(
        true
      )
      expect(probe.closed).toEqual(['cancel'])
      expect(probe.writes).toEqual([])

      yield* Deferred.succeed(probe.release, undefined)
      yield* TestClock.adjust('4 seconds')

      expect(yield* Fiber.join(sibling)).toBe('keep')
      expect(yield* Ref.get(probe.attempts)).toEqual(['cancel', 'keep'])
      expect(probe.writes).toEqual(['keep'])
      expect(probe.closed).toEqual(['cancel', 'keep'])
    }),
  }))
```
