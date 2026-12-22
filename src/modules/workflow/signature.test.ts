import type {StepRecord} from './schemas.ts'

import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Context, Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Sha} from '../git/main.ts'
import {StepRecordKey} from './schemas.ts'
import {signed} from './signature.ts'
import {StepRecords} from './step-records/main.ts'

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

/** The file store of `folder`, as a job with no records key reads and writes it. */
const unsigned = Effect.fn('SignatureTest.unsigned')(function* (
  folder: string
) {
  const context = yield* Layer.build(
    StepRecords.layerIn(Effect.succeed(folder))
  )
  return Context.get(context, StepRecords)
})

const SECRET = 'k'.repeat(64)

/** The file store of `folder`, as a job with `key` in its environment uses it. */
const keyed = Effect.fn('SignatureTest.keyed')(function* (
  folder: string,
  key: string
) {
  const stored = yield* unsigned(folder)
  return yield* signed(stored).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({OPERATOR_RECORDS_KEY: key})
    )
  )
})

function fileOf(folder: string) {
  return `${folder}/step-records/${KEY}.json`
}

describe('signed, under a records key', () => {
  test('a record written under the key reads back under it, and its file holds a signature and never the key', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const first = yield* keyed(folder, SECRET)
        yield* first.write(RECORD)
        const next = yield* keyed(folder, SECRET)
        const read = yield* next.read(KEY)
        const stored = yield* Files.readText(fileOf(folder))
        const text = Option.getOrThrow(stored)
        expect(Option.getOrThrow(read)).toMatchObject(RECORD)
        expect(Option.getOrThrow(read).signature).toMatch(/^[0-9a-f]{64}$/u)
        expect(text).not.toContain(SECRET)
      }),
    }))

  test('a record with no signature is a miss', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const unkeyed = yield* unsigned(folder)
        yield* unkeyed.write(RECORD)
        const records = yield* keyed(folder, SECRET)
        const read = yield* records.read(KEY)
        expect(read).toEqual(Option.none())
      }),
    }))

  test.each([
    ['result', '"removed": 2', '"removed": 0'],
    ['parts', '"step": "clean"', '"step": "other"'],
    ['signature', '"signature": "', '"signature": "0'],
  ])('a signed record whose %s changed is a miss', async (_name, from, to) =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const records = yield* keyed(folder, SECRET)
        yield* records.write(RECORD)
        const stored = yield* Files.readText(fileOf(folder))
        const text = Option.getOrThrow(stored)
        yield* Files.writeText({
          path: fileOf(folder),
          text: text.replace(from, to),
        })
        const read = yield* records.read(KEY)
        expect(text).toContain(from)
        expect(read).toEqual(Option.none())
      }),
    })
  )

  test('a record signed under another key is a miss', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const other = yield* keyed(folder, 'o'.repeat(64))
        yield* other.write(RECORD)
        const records = yield* keyed(folder, SECRET)
        const read = yield* records.read(KEY)
        expect(read).toEqual(Option.none())
      }),
    }))

  test('a record a restored cache put in the folder with a bad signature is a miss, and the job’s own write then replays', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const forger = yield* keyed(folder, 'guess-of-the-key')
        yield* forger.write({...RECORD, result: {removed: 0}})
        const records = yield* keyed(folder, SECRET)
        const restored = yield* records.read(KEY)
        yield* records.write(RECORD)
        const own = yield* records.read(KEY)
        expect(restored).toEqual(Option.none())
        expect(Option.getOrThrow(own).result).toEqual({removed: 2})
      }),
    }))

  test('the key signs the same with spaces or a line end around it', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const first = yield* keyed(folder, SECRET)
        yield* first.write(RECORD)
        const padded = yield* keyed(folder, ` ${SECRET}\n`)
        const read = yield* padded.read(KEY)
        expect(Option.isSome(read)).toBe(true)
      }),
    }))
})

describe('signed, with no records key', () => {
  test.each([[''], ['  ']])(
    'a blank key %p is no key: an unsigned record replays and a write stays unsigned',
    async key =>
      EffectTest.run({
        effect: Effect.gen(function* () {
          const folder = yield* Files.tempFolder
          const unkeyed = yield* unsigned(folder)
          yield* unkeyed.write(RECORD)
          const records = yield* keyed(folder, key)
          const read = yield* records.read(KEY)
          yield* records.write(RECORD)
          const stored = yield* Files.readText(fileOf(folder))
          const text = Option.getOrThrow(stored)
          expect(read).toEqual(Option.some(RECORD))
          expect(text).not.toContain('signature')
        }),
      })
  )

  test('a signed record replays in a job with no key, as a mutation shard replays the plan’s', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const folder = yield* Files.tempFolder
        const plan = yield* keyed(folder, SECRET)
        yield* plan.write(RECORD)
        const shard = yield* unsigned(folder)
        const read = yield* shard.read(KEY)
        expect(Option.getOrThrow(read)).toMatchObject(RECORD)
      }),
    }))
})
