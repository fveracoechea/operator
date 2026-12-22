import {Effect, Option, Schema} from 'effect'
import {rm} from 'node:fs/promises'
import {join} from 'node:path'

import {Files} from '../../src/lib/files.ts'

/** The part of `jsr.json` that decides which files a release ships. */
const JsrConfig = Schema.Struct({
  publish: Schema.Struct({
    include: Schema.Array(Schema.String),
    exclude: Schema.Array(Schema.String),
  }),
})

const JsonObject = Schema.Record(Schema.String, Schema.Unknown)

const Manifest = Schema.Struct({name: Schema.String, version: Schema.String})

/** The page JSR shows for the package, which the artifact ships as `README.md`. */
const JSR_PAGE = 'docs/jsr/README.md'

export interface StageInput {
  readonly root: string
  readonly out: string
}

export interface Staged {
  readonly out: string
  readonly name: string
  readonly version: string
}

const readJson = Effect.fnUntraced(function* <S extends Schema.Top>(
  path: string,
  schema: S
) {
  const read = yield* Files.readJson({path, schema}).pipe(Effect.orDie)
  if (Option.isNone(read)) return yield* Effect.die(`${path} is missing`)
  return read.value
})

const selected = Effect.fnUntraced(function* (
  root: string,
  config: typeof JsrConfig.Type
) {
  const {include, exclude} = config.publish
  const found = yield* Effect.forEach(include, pattern =>
    Files.glob({cwd: root, pattern})
  )
  const excluded = exclude.map(pattern => new Bun.Glob(pattern))
  return [...new Set(found.flat())]
    .filter(path => !excluded.some(glob => glob.match(path)))
    .toSorted()
})

/**
 * Writes the release artifact to `out`: the files `jsr.json` publishes, the JSR
 * page as `README.md`, and `jsr.json` at the version `package.json` holds, so
 * JSR publishes from it and Nix installs it, byte for byte the same tree.
 *
 * @see tooling/README.md, section `release/`
 */
const stage = Effect.fnUntraced(function* (input: StageInput) {
  const {root, out} = input
  const jsrPath = join(root, 'jsr.json')
  const config = yield* readJson(jsrPath, JsrConfig)
  const {name, version} = yield* readJson(join(root, 'package.json'), Manifest)
  const jsr = yield* readJson(jsrPath, JsonObject)
  yield* Effect.promise(() => rm(out, {recursive: true, force: true}))
  const paths = yield* selected(root, config)
  yield* Effect.forEach(paths, path =>
    Files.copy({from: join(root, path), to: join(out, path)})
  )
  yield* Files.copy({from: join(root, JSR_PAGE), to: join(out, 'README.md')})
  yield* Files.writeText({
    path: join(out, 'jsr.json'),
    text: `${JSON.stringify({...jsr, version}, null, 2)}\n`,
  })
  return {out, name, version} satisfies Staged
})

export const Artifact = {stage}
