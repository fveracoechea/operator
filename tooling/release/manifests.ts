import type {ReadJsonInput} from '../../src/lib/files.ts'

import {Effect, Option, Schema} from 'effect'

import {Files} from '../../src/lib/files.ts'

/**
 * The part of `package.json` a release reads, in the checkout and in the
 * artifact alike.
 */
export const PackageManifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  bin: Schema.Struct({operator: Schema.String}),
  dependencies: Schema.Record(Schema.String, Schema.String),
})

/**
 * The part of `jsr.json` a release reads: the exports, and the rules that pick
 * the files it ships.
 */
export const JsrConfig = Schema.Struct({
  exports: Schema.Record(Schema.String, Schema.String),
  publish: Schema.Struct({
    include: Schema.Array(Schema.String),
    exclude: Schema.Array(Schema.String),
  }),
})

/**
 * A JSON file the release cannot go on without, so a missing or malformed one
 * dies.
 */
export const readJson = Effect.fnUntraced(function* <S extends Schema.Top>(
  input: ReadJsonInput<S>
) {
  const read = yield* Files.readJson(input).pipe(Effect.orDie)
  if (Option.isNone(read)) return yield* Effect.die(`${input.path} is missing`)
  return read.value
})
