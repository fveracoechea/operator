import {Effect, Schema} from 'effect'
import {rm} from 'node:fs/promises'

import {Files} from '../../src/lib/files.ts'
import {JsrConfig, PackageManifest, readJson} from './manifests.ts'

const JsonObject = Schema.Record(Schema.String, Schema.Unknown)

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

interface SelectedInput {
  readonly root: string
  readonly config: typeof JsrConfig.Type
}

/** Node's `rm`, since no Bun API deletes a folder. */
function removeFolder(path: string) {
  return Effect.promise(() => rm(path, {recursive: true, force: true}))
}

const selected = Effect.fnUntraced(function* (input: SelectedInput) {
  const {root, config} = input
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
  const jsrPath = `${root}/jsr.json`
  const config = yield* readJson({path: jsrPath, schema: JsrConfig})
  const {name, version} = yield* readJson({
    path: `${root}/package.json`,
    schema: PackageManifest,
  })
  const jsr = yield* readJson({path: jsrPath, schema: JsonObject})
  yield* removeFolder(out)
  const paths = yield* selected({root, config})
  yield* Effect.forEach(paths, path =>
    Files.copy({from: `${root}/${path}`, to: `${out}/${path}`})
  )
  yield* Files.copy({from: `${root}/${JSR_PAGE}`, to: `${out}/README.md`})
  yield* Files.writeText({
    path: `${out}/jsr.json`,
    text: `${JSON.stringify({...jsr, version}, null, 2)}\n`,
  })
  return {out, name, version} satisfies Staged
})

export const Artifact = {stage}
