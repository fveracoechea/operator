import {expect, test} from 'bun:test'
import {Duration, Effect, Fiber} from 'effect'
import {TestClock} from 'effect/testing'

import {EffectTest} from '../../lib/effect-test.ts'
import {openGateOutput} from './gate-output.ts'

function observedStream(text: string) {
  const captured = Promise.withResolvers<void>()
  let sent = false
  const readable = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent) {
          captured.resolve()
          return
        }
        sent = true
        controller.enqueue(new TextEncoder().encode(text))
      },
    },
    {highWaterMark: 0}
  )
  return {readable, captured: captured.promise}
}

test('keeps safe bytes already captured at timeout and omits a key whose start fell between excerpts', async () =>
  EffectTest.run({
    effect: Effect.gen(function* () {
      const exited = Promise.withResolvers<number>()
      const stdout = observedStream(
        `${' '.repeat(20_000)}\n-----BEGIN PRIVATE KEY-----\n${' '.repeat(80_000)}\nsynthetic-private-key-fragment\n`
      )
      const stderr = observedStream('before timeout\n')
      const output = yield* openGateOutput([])
      const pending = yield* output
        .observe({
          child: {
            stdout: stdout.readable,
            stderr: stderr.readable,
            exited: exited.promise,
            exitCode: null,
          },
          timeout: Duration.seconds(1),
        })
        .pipe(Effect.forkScoped)
      yield* Effect.promise(async () => {
        await Promise.all([stdout.captured, stderr.captured])
      })
      yield* TestClock.adjust('1 second')
      const completion = yield* Fiber.join(pending)
      expect(completion.exitCode).toBeUndefined()
      const {log} = output.report()
      expect(log).toContain('before timeout')
      expect(log).toContain('possible private key')
      expect(log).not.toContain('synthetic-private-key-fragment')
    }),
  }))
