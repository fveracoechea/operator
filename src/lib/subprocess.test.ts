import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Fiber} from 'effect'

import {EffectTest} from './effect-test.ts'
import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

describe('Subprocess.run', () => {
  test('returns the exit code, stdout and stderr', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const result = yield* Subprocess.run({
          cmd: ['bash', '-c', 'echo out; echo err >&2; exit 3'],
        })
        expect(result).toEqual({exitCode: 3, stdout: 'out\n', stderr: 'err\n'})
      }),
    }))

  test('runs in the given folder with the given environment added', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const result = yield* Subprocess.run({
          cmd: ['bash', '-c', 'pwd -P; echo "$OPERATOR_PROBE"'],
          cwd: '/',
          env: {OPERATOR_PROBE: 'set'},
        })
        expect(result.stdout).toBe('/\nset\n')
      }),
    }))

  test('leaves out an inherited variable given as undefined', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const result = yield* Subprocess.run({
          cmd: ['bash', '-c', 'printenv HOME || echo unset'],
          env: {HOME: undefined},
        })
        expect(Bun.env.HOME).toBeString()
        expect(result.stdout).toBe('unset\n')
      }),
    }))

  test('writes the given stdin to the process', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const result = yield* Subprocess.run({cmd: ['cat'], stdin: 'piped'})
        expect(result.stdout).toBe('piped')
      }),
    }))

  test('kills the process when the fiber is interrupted', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const marker = `${yield* Files.tempFolder}/touched`
        const fiber = yield* Effect.forkChild(
          Subprocess.run({cmd: ['bash', '-c', `sleep 2; touch ${marker}`]})
        )
        yield* Effect.sleep('100 millis')
        yield* Fiber.interrupt(fiber)
        const exit = yield* fiber.pipe(Fiber.join, Effect.exit)
        yield* Effect.sleep('2500 millis')
        const touched = yield* Files.exists(marker)
        expect({interrupted: Exit.hasInterrupts(exit), touched}).toEqual({
          interrupted: true,
          touched: false,
        })
      }),
    }))
})
