import type {ProjectRoot} from './schemas.ts'

import {Effect, Option, Predicate, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {InvalidSettings} from './errors.ts'

/** Settings decoded from an object, such as a Struct. */
export type SettingsSchema = Schema.Top & {readonly Encoded: object}

/** A flag left undefined is no flag, so the file's value stands. */
export type SettingsFlags<S extends SettingsSchema> = {
  readonly [K in keyof S['Encoded']]?: S['Encoded'][K] | undefined
}

export interface SettingsInput<S extends SettingsSchema> {
  readonly root: ProjectRoot
  readonly key: string
  readonly schema: S
  readonly flags?: SettingsFlags<S>
}

const Manifest = Schema.Struct({
  operator: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
})

function invalidSettings(key: string) {
  return (error: Schema.SchemaError) =>
    new InvalidSettings({key, reason: error.message})
}

export const Settings = {
  settings: Effect.fn('Project.settings')(function* <S extends SettingsSchema>(
    input: SettingsInput<S>
  ) {
    const {root, key, schema, flags = {}} = input
    const manifest = yield* Files.readJson({
      path: `${root}/package.json`,
      schema: Manifest,
    }).pipe(Effect.mapError(invalidSettings(key)))
    const own = manifest.pipe(
      Option.flatMapNullishOr(read => read.operator?.[key]),
      Option.getOrElse((): unknown => ({}))
    )
    const defined = Object.fromEntries(
      Object.entries(flags).filter(([, value]) => value !== undefined)
    )
    const merged = Predicate.isObject(own) ? {...own, ...defined} : own
    return yield* Schema.decodeUnknownEffect(schema)(merged).pipe(
      Effect.mapError(invalidSettings(key))
    )
  }),
}
