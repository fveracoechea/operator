import type {StepRecord} from '../schemas.ts'

import {describe, expect, test} from 'bun:test'
import {Context, Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../../lib/effect-test.ts'
import {Files} from '../../../lib/files.ts'
import {Sha} from '../../git/main.ts'
import {StepRecordKey} from '../schemas.ts'
import {StepRecords} from './main.ts'

const KEY = StepRecordKey.make('a'.repeat(64))

const RECORD: StepRecord = {
  key: KEY,
  parts: {
    workflow: 'comment-cleanup',
    step: 'clean',
    input: {paths: ['README.md']},
    version: 1,
    build: '1.0.0',
    tree: Sha.make('b'.repeat(40)),
  },
  result: {removed: 2},
  startedAt: 1,
  endedAt: 2,
}

/** The service one build of `layer` gives. */
const built = Effect.fn('StepRecordsTest.built')(function* (
  layer: Layer.Layer<StepRecords>
) {
  const context = yield* Layer.build(layer)
  return Context.get(context, StepRecords)
})

describe('StepRecords.layerIn', () => {
  test('a record written in one run reads back in the next, from <folder>/step-records/', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const layer = StepRecords.layerIn(Effect.succeed(folder))
        const first = yield* built(layer)
        const before = yield* first.read(KEY)
        yield* first.write(RECORD)
        const next = yield* built(layer)
        const after = yield* next.read(KEY)
        const file = yield* Files.exists(`${folder}/step-records/${KEY}.json`)
        expect(before).toEqual(Option.none())
        expect(after).toEqual(Option.some(RECORD))
        expect(file).toBe(true)
      }),
    }))

  test('a record file that does not decode reads as none', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        yield* Files.writeText({
          path: `${folder}/step-records/${KEY}.json`,
          text: '{"key": "nope"}\n',
        })
        const records = yield* built(
          StepRecords.layerIn(Effect.succeed(folder))
        )
        const read = yield* records.read(KEY)
        expect(read).toEqual(Option.none())
      }),
    }))
})

describe('StepRecords.layerMemory', () => {
  test('a written record reads back within one build, and a fresh build starts empty', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const records = yield* built(StepRecords.layerMemory)
        const before = yield* records.read(KEY)
        yield* records.write(RECORD)
        const after = yield* records.read(KEY)
        const fresh = yield* built(StepRecords.layerMemory)
        const empty = yield* fresh.read(KEY)
        expect(before).toEqual(Option.none())
        expect(after).toEqual(Option.some(RECORD))
        expect(empty).toEqual(Option.none())
      }),
    }))
})
