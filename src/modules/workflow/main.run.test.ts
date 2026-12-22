import type {WorkflowDefinition} from './main.ts'
import type {Scope} from 'effect'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Git, Sha} from '../git/main.ts'
import {RunId, Workflow} from './main.ts'

const Input = Schema.Struct({word: Schema.String})
const Result = Schema.Struct({shout: Schema.String})

/** One Step that shouts a word, pushing the word to `calls` when it runs. */
function shout(calls: string[]) {
  return {
    name: 'shout',
    summary: 'Shouts a word',
    input: Input,
    result: Result,
    run: Effect.fn('Shout.run')(function* (input: typeof Input.Type) {
      const workflow = yield* Workflow
      const loud = yield* workflow.step(
        {name: 'shout', input, success: Schema.String, version: 1},
        Effect.sync(() => {
          calls.push(input.word)
          return input.word.toUpperCase()
        })
      )
      return {shout: loud}
    }),
  } satisfies WorkflowDefinition<typeof Input, typeof Result>
}

const memoryLayer = Workflow.layerMemory.pipe(
  Layer.provide(
    Layer.mock(Git, {treeHash: () => Effect.succeed(Sha.make('a'.repeat(40)))})
  )
)

/** A git repo with one commit of `a.ts`. */
const repo = Effect.fn('WorkflowTest.repo')(function* () {
  const cwd = yield* Files.tempFolder
  const result = yield* Subprocess.run({
    cmd: [
      'bash',
      '-ec',
      [
        'git init -q -b main',
        'git config user.email test@example.com',
        'git config user.name Test',
        "printf 'const a = 1\\n' > a.ts",
        'git add -A',
        'git commit -q -m init',
      ].join('\n'),
    ],
    cwd,
  })
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return cwd
})

interface InFolderInput<A, E> {
  readonly layer: Layer.Layer<Workflow>
  readonly folder: Effect.Effect<string, never, Scope.Scope>
  readonly body: (folder: string) => Effect.Effect<A, E, Workflow>
}

/** Runs a test with `.operator/` in a fresh folder. */
async function inFolder<A, E>(input: InFolderInput<A, E>) {
  const {layer, folder, body} = input
  return EffectTest.runLive({
    layer,
    effect: Effect.gen(function* () {
      const directory = yield* folder
      return yield* body(directory).pipe(
        Effect.provideService(Workflow.Directory, directory)
      )
    }),
  })
}

/** The record files under `.operator/step-records/`, by name. */
const recordFiles = Effect.fn('WorkflowTest.recordFiles')(function* (
  folder: string
) {
  const listed = yield* Subprocess.run({
    cmd: ['ls', `${folder}/.operator/step-records`],
  })
  return listed.stdout.split('\n').filter(name => name !== '')
})

function named(runId: string) {
  return Effect.provideService(Workflow.RunId, Option.some(RunId.make(runId)))
}

describe('Workflow.run folder', () => {
  test('writes input.json and result.json under .operator/runs, and ignores .operator', async () =>
    inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: folder =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const run = yield* workflow
            .run({definition: shout([]), input: {word: 'hi'}})
            .pipe(named('r1'))
          const files = yield* Effect.all(
            [
              Files.readText(`${folder}/.operator/runs/r1/input.json`),
              Files.readText(`${folder}/.operator/runs/r1/result.json`),
              Files.readText(`${folder}/.operator/.gitignore`),
            ],
            {concurrency: 'unbounded'}
          )
          expect(run).toEqual({
            _tag: 'Finished',
            runId: RunId.make('r1'),
            folder: `${folder}/.operator/runs/r1`,
            result: {shout: 'HI'},
          })
          expect(files).toEqual([
            Option.some('{\n  "word": "hi"\n}\n'),
            Option.some('{\n  "shout": "HI"\n}\n'),
            Option.some('*\n'),
          ])
        }),
    }))

  test('writes an artifact into the run folder and gives its path', async () =>
    inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: folder =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const noting = {
            ...shout([]),
            run: Effect.fn('Note.run')(function* (input: typeof Input.Type) {
              const notes = yield* Workflow
              const path = yield* notes.artifact({
                name: 'note.md',
                text: `${input.word}\n`,
              })
              return {shout: path}
            }),
          } satisfies WorkflowDefinition<typeof Input, typeof Result>
          const run = yield* workflow
            .run({definition: noting, input: {word: 'hi'}})
            .pipe(Effect.map(Workflow.finished), named('r1'))
          const note = yield* Files.readText(run.result.shout)
          expect(run.result.shout).toBe(`${folder}/.operator/runs/r1/note.md`)
          expect(note).toEqual(Option.some('hi\n'))
        }),
    }))

  test('generates a new run id for each run when none is set', async () =>
    inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: () =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const definition = shout([])
          const first = yield* workflow.run({definition, input: {word: 'a'}})
          const second = yield* workflow.run({definition, input: {word: 'a'}})
          expect(first.runId).not.toBe(second.runId)
          expect(first.folder).toEndWith(`/.operator/runs/${first.runId}`)
        }),
    }))

  test('fails on a run id that already exists, before any Step runs', async () => {
    const calls: string[] = []
    await inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: () =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const definition = shout(calls)
          yield* workflow
            .run({definition, input: {word: 'a'}})
            .pipe(named('taken'))
          const error = yield* workflow
            .run({definition, input: {word: 'b'}})
            .pipe(named('taken'), Effect.flip)
          expect(error._tag).toBe('Workflow.RunExists')
          expect(calls).toEqual(['a'])
        }),
    })
  })

  test('continues a run on its stored input, replaying what finished', async () => {
    const calls: string[] = []
    await inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: () =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const definition = shout(calls)
          const runId = RunId.make('again')
          yield* workflow
            .run({definition, input: {word: 'hey'}})
            .pipe(named('again'))
          const continued = yield* workflow
            .continueRun({definition, runId})
            .pipe(Effect.map(Workflow.finished))
          expect(continued.result).toEqual({shout: 'HEY'})
          expect(continued.runId).toBe(runId)
          expect(calls).toEqual(['hey'])
        }),
    })
  })

  test('an artifact outside a run is a defect', async () =>
    inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: () =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const exit = yield* workflow
            .artifact({name: 'review.md', text: ''})
            .pipe(Effect.exit)
          expect(exit._tag).toBe('Failure')
        }),
    }))

  test('fails to continue a run that does not exist', async () =>
    inFolder({
      layer: memoryLayer,
      folder: Files.tempFolder,
      body: () =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const error = yield* workflow
            .continueRun({definition: shout([]), runId: RunId.make('nope')})
            .pipe(Effect.flip)
          expect(error._tag).toBe('Workflow.RunNotFound')
        }),
    }))
})

describe('Workflow.layer, Step Records on disk in a git repo', () => {
  test('writes one file per Step and replays it, since .operator ignores itself', async () => {
    const calls: string[] = []
    await inFolder({
      layer: Workflow.layer,
      folder: repo(),
      body: folder =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const definition = shout(calls)
          yield* workflow.run({definition, input: {word: 'hi'}})
          const replayed = yield* workflow
            .run({definition, input: {word: 'hi'}})
            .pipe(
              Effect.map(Workflow.finished),
              Effect.provideService(Workflow.Records, 'strict')
            )
          const names = yield* recordFiles(folder)
          expect(replayed.result).toEqual({shout: 'HI'})
          expect(calls).toEqual(['hi'])
          expect(names).toHaveLength(1)
          expect(names[0]).toMatch(/^[0-9a-f]{64}\.json$/u)
        }),
    })
  })

  test('an uncommitted edit or an untracked file misses', async () => {
    const calls: string[] = []
    await inFolder({
      layer: Workflow.layer,
      folder: repo(),
      body: folder =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const again = workflow.run({
            definition: shout(calls),
            input: {word: 'hi'},
          })
          yield* again
          yield* Files.writeText({
            path: `${folder}/a.ts`,
            text: 'const a = 2\n',
          })
          yield* again
          yield* Files.writeText({
            path: `${folder}/b.ts`,
            text: 'const b = 1\n',
          })
          yield* again
          yield* again
          expect(calls).toEqual(['hi', 'hi', 'hi'])
        }),
    })
  })

  test('a record file that is not a Step Record is a miss', async () => {
    const calls: string[] = []
    await inFolder({
      layer: Workflow.layer,
      folder: repo(),
      body: folder =>
        Effect.gen(function* () {
          const workflow = yield* Workflow
          const definition = shout(calls)
          yield* workflow.run({definition, input: {word: 'hi'}})
          const [name] = yield* recordFiles(folder)
          yield* Files.writeText({
            path: `${folder}/.operator/step-records/${name}`,
            text: '{"not": "a record"}',
          })
          yield* workflow.run({definition, input: {word: 'hi'}})
          expect(calls).toEqual(['hi', 'hi'])
        }),
    })
  })
})
