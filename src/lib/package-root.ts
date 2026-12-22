import {Effect, Schema} from 'effect'

import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

const Manifest = Schema.Struct({version: Schema.String})

/** Two folders up from `src/lib`, in the repo and in an installed package alike. */
const path = Bun.fileURLToPath(new URL('../..', import.meta.url)).replace(
  /\/$/u,
  ''
)

const versionAt = Effect.fnUntraced(function* (root: string) {
  const manifest = yield* Files.readJson({
    path: `${root}/package.json`,
    schema: Manifest,
  }).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie)
  return manifest.version
})

/**
 * The version, plus the commit when the root is the top of a git checkout,
 * since operator run from source changes with every commit and not its version.
 */
const buildAt = Effect.fnUntraced(function* (root: string) {
  const version = yield* versionAt(root)
  const git = yield* Subprocess.run({
    cmd: ['git', 'rev-parse', '--show-toplevel', 'HEAD'],
    cwd: root,
  })
  const [top, head] = git.stdout.trim().split('\n')
  if (git.exitCode !== 0 || top !== root || head === undefined) return version
  return `${version}+${head}`
})

/**
 * The one place that finds operator's own package root, so no other file climbs
 * out of its folder with `import.meta`.
 *
 * @see https://github.com/terzo-ai/jarvis/issues/371#issuecomment-7360447808
 */
export const PackageRoot = {
  path,
  version: versionAt(path),
  build: buildAt(path),
  buildAt,
}
