import type {WorkflowDefinition} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Fiber, Layer, Option, Schedule, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Git, Sha} from '../git/main.ts'
import {RunId, Workflow} from './main.ts'

const Input = Schema.Struct({word: Schema.String})
const Result = Schema.Struct({shout: Schema.String})

const shout = {
  name: 'shout',
  summary: 'Shouts a word',
  input: Input,
  result: Result,
  run: () => Effect.succeed({shout: ''}),
} satisfies WorkflowDefinition<typeof Input, typeof Result>

const layer = Workflow.layerMemory.pipe(
  Layer.provide(
    Layer.mock(Git, {treeHash: () => Effect.succeed(Sha.make('a'.repeat(40)))})
  )
)

/**
 * A stand-in for `operator`, which writes its arguments to `argv` in its
 * folder, then runs `body` with the run folder of `--run-id` in `$folder`.
 */
const fakeCli = Effect.fn('SpawnTest.fakeCli')(function* (body: string) {
  const bin = yield* Files.tempFolder
  const script = `${bin}/operator`
  yield* Files.writeText({
    path: script,
    text: [
      'printf "%s\\n" "$@" > "$(dirname "$0")/argv"',
      'while [ "$1" != "--run-id" ] && [ "$1" != "--continue" ]; do shift; done',
      'folder=".operator/runs/$2"',
      'mkdir -p "$folder"',
      body,
    ].join('\n'),
  })
  return {cli: ['bash', script], argv: `${bin}/argv`, bin}
})

const isAlive = Effect.fn('SpawnTest.isAlive')(function* (pid: string) {
  const probe = yield* Subprocess.run({cmd: ['kill', '-0', pid]})
  return probe.exitCode === 0
})

describe('Workflow.spawn', () => {
  test('runs operator workflow with the local Profile, a new run id and the encoded input, and returns the summary, files and decoded result', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli(
          [
            `printf '{"shout": "HI"}\\n' > "$folder/result.json"`,
            `printf 'diff\\n' > "$folder/patch.diff"`,
            'echo "shout shouted 1 word."',
            'echo "Run folder: $PWD/$folder"',
          ].join('\n')
        )
        const workflow = yield* Workflow
        const spawned = yield* workflow
          .spawn({
            definition: shout,
            input: {word: 'hi'},
            cwd,
            profile: 'local',
          })
          .pipe(Effect.provideService(Workflow.Cli, fake.cli))
        const argv = yield* Files.readText(fake.argv)
        const real = yield* Files.canonical({root: cwd, path: '.'})
        const folder = `${real}/.operator/runs/${spawned.runId}`
        expect(argv).toEqual(
          Option.some(
            [
              'workflow',
              'shout',
              '--profile',
              'local',
              '--run-id',
              spawned.runId,
              '--input',
              '{"word":"hi"}',
              '',
            ].join('\n')
          )
        )
        expect(spawned).toEqual({
          runId: spawned.runId,
          folder,
          summary: `shout shouted 1 word.\nRun folder: ${folder}`,
          files: [`${folder}/patch.diff`, `${folder}/result.json`],
          result: {shout: 'HI'},
        })
      }),
    }))

  test('continues a run with --continue, its run id and the extra flags, and returns that run', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli(
          [
            `printf '{"shout": "HO"}\\n' > "$folder/result.json"`,
            'echo "shout shouted 2 words."',
          ].join('\n')
        )
        const workflow = yield* Workflow
        const spawned = yield* workflow
          .spawn({
            definition: shout,
            continue: RunId.make('r1'),
            flags: ['--loud', '{"word": "ho"}'],
            cwd,
            profile: 'local',
          })
          .pipe(Effect.provideService(Workflow.Cli, fake.cli))
        const argv = yield* Files.readText(fake.argv)
        const real = yield* Files.canonical({root: cwd, path: '.'})
        const folder = `${real}/.operator/runs/r1`
        expect(argv).toEqual(
          Option.some(
            [
              'workflow',
              'shout',
              '--profile',
              'local',
              '--continue',
              'r1',
              '--loud',
              '{"word": "ho"}',
              '',
            ].join('\n')
          )
        )
        expect(spawned).toEqual({
          runId: RunId.make('r1'),
          folder,
          summary: 'shout shouted 2 words.',
          files: [`${folder}/result.json`],
          result: {shout: 'HO'},
        })
      }),
    }))

  test('gives each spawn its own run id', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli(
          `printf '{"shout": "HI"}\\n' > "$folder/result.json"`
        )
        const workflow = yield* Workflow
        const spawn = workflow
          .spawn({
            definition: shout,
            input: {word: 'hi'},
            cwd,
            profile: 'local',
          })
          .pipe(Effect.provideService(Workflow.Cli, fake.cli))
        const first = yield* spawn
        const second = yield* spawn
        expect(first.runId).not.toBe(second.runId)
      }),
    }))

  test('fails with SpawnFailed and the stderr when the command fails', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli('echo "error: no such path" >&2; exit 2')
        const workflow = yield* Workflow
        const error = yield* workflow
          .spawn({
            definition: shout,
            input: {word: 'hi'},
            cwd,
            profile: 'local',
          })
          .pipe(Effect.provideService(Workflow.Cli, fake.cli), Effect.flip)
        expect(error).toMatchObject({
          _tag: 'Workflow.SpawnFailed',
          workflow: 'shout',
          exitCode: 2,
          stderr: 'error: no such path\n',
        })
        expect(error.message).toBe(
          'operator workflow shout exited with 2: error: no such path'
        )
      }),
    }))

  test('kills the command when the spawn is interrupted', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli(
          'echo $$ > "$(dirname "$0")/pid"; exec sleep 30'
        )
        const workflow = yield* Workflow
        const fiber = yield* workflow
          .spawn({
            definition: shout,
            input: {word: 'hi'},
            cwd,
            profile: 'local',
          })
          .pipe(Effect.provideService(Workflow.Cli, fake.cli), Effect.forkChild)
        const pid = yield* Files.readText(`${fake.bin}/pid`).pipe(
          Effect.flatMap(Effect.fromOption),
          Effect.retry({times: 200, schedule: Schedule.spaced('25 millis')}),
          Effect.map(text => text.trim())
        )
        const running = yield* isAlive(pid)
        yield* Fiber.interrupt(fiber)
        const afterStop = yield* isAlive(pid).pipe(
          Effect.repeat({
            until: alive => !alive,
            schedule: Schedule.spaced('25 millis'),
            times: 80,
          })
        )
        expect({running, afterStop}).toEqual({running: true, afterStop: false})
      }),
    }))

  test('runs with the Profile its caller names', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* Files.tempFolder
        const fake = yield* fakeCli(
          `printf '{"shout": "HI"}\\n' > "$folder/result.json"`
        )
        const workflow = yield* Workflow
        yield* workflow
          .spawn({definition: shout, input: {word: 'hi'}, cwd, profile: 'ci'})
          .pipe(Effect.provideService(Workflow.Cli, fake.cli))
        const argv = yield* Files.readText(fake.argv)
        expect(Option.getOrThrow(argv).split('\n').slice(0, 4)).toEqual([
          'workflow',
          'shout',
          '--profile',
          'ci',
        ])
      }),
    }))
})
