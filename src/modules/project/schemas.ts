import {Effect, Option, Schema, SchemaTransformation} from 'effect'

import {Files} from '../../lib/files.ts'

/** The folder of a Consumer Project that holds its `package.json`. */
export const ProjectRoot = Schema.String.pipe(Schema.brand('Project.Root'))
export type ProjectRoot = typeof ProjectRoot.Type

/**
 * A path setting as a path in the project, relative to its root with no
 * trailing `/`, so `./src/` and `src` name the one folder a check compares
 * with the paths an edit touched.
 */
export const ProjectPath = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({
      decode: path => Files.normalize(path).replace(/\/$/u, ''),
      encode: path => path,
    })
  )
)

/** A script as `package.json` holds it, where a blank one is none. */
const Script = Schema.Trim.check(Schema.isNonEmpty())

/**
 * A `package.json` that publishes a `test` script, with its `test:file` script
 * when it has a usable one.
 */
export const TestManifest = Schema.Struct({
  scripts: Schema.Struct({
    test: Script,
    'test:file': Schema.OptionFromOptionalKey(Script).pipe(
      Schema.catchDecoding(() => Effect.succeedSome(Option.none()))
    ),
  }),
})
