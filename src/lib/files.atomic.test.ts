import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schema} from 'effect'

import {EffectTest} from './effect-test.ts'
import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

const Note = Schema.Struct({title: Schema.String})

describe('Files.writeJson over a file that exists', () => {
  test('puts a whole new file in its place, so a reader of the old one never sees half of the new', async () =>
    EffectTest.run({
      effect: Effect.gen(function* () {
        const root = yield* Files.tempFolder
        const path = `${root}/note.json`
        yield* Files.writeJson({path, schema: Note, value: {title: 'old'}})
        yield* Subprocess.run({cmd: ['ln', path, `${root}/held-open.json`]})
        yield* Files.writeJson({path, schema: Note, value: {title: 'new'}})
        const held = yield* Files.readJson({
          path: `${root}/held-open.json`,
          schema: Note,
        })
        const written = yield* Files.readJson({path, schema: Note})
        const names = yield* Files.entries(root)
        expect(held).toEqual(Option.some({title: 'old'}))
        expect(written).toEqual(Option.some({title: 'new'}))
        expect(names.map(({name}) => name).toSorted()).toEqual([
          'held-open.json',
          'note.json',
        ])
      }),
    }))
})
