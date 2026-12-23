import {describe, expect, test} from 'bun:test'
import {Effect, Fiber} from 'effect'

import {EffectTest} from './effect-test.ts'
import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

describe('Subprocess.run, interrupted', () => {
  test('returns only once the process has ended, so what it cleans up on its way out is done', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const script = `trap 'sleep 0.3; touch ${folder}/cleaned; exit 0' TERM; touch ${folder}/started; sleep 5 & wait`
        const fiber = yield* Effect.forkChild(
          Subprocess.run({cmd: ['bash', '-c', script]})
        )
        yield* Files.exists(`${folder}/started`).pipe(
          Effect.repeat({until: started => started})
        )
        yield* Fiber.interrupt(fiber)
        const cleaned = yield* Files.exists(`${folder}/cleaned`)
        expect(cleaned).toBe(true)
      }),
    }))

  test(
    'kills a process that ignores the stop, so an interrupt cannot hang',
    async () =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const folder = yield* Files.tempFolder
          const script = `trap '' TERM; echo $$ > ${folder}/pid; touch ${folder}/started; while true; do sleep 0.1; done`
          const fiber = yield* Effect.forkChild(
            Subprocess.run({cmd: ['bash', '-c', script]})
          )
          yield* Files.exists(`${folder}/started`).pipe(
            Effect.repeat({until: started => started})
          )
          yield* Fiber.interrupt(fiber)
          const alive = yield* Subprocess.run({
            cmd: ['bash', '-c', `kill -0 "$(cat ${folder}/pid)"`],
          })
          expect(alive.exitCode).not.toBe(0)
        }),
      }),
    20_000
  )
})
