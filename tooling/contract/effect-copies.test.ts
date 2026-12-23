import {expect, test} from 'bun:test'
import {join} from 'node:path'

import {repo} from './fixtures/operator.ts'

const NODE_MODULES = join(repo, 'node_modules')

interface Manifest {
  readonly name?: string
  readonly version?: string
}

interface Copy {
  readonly name: string
  readonly path: string
  readonly version: string
}

/** Whether a manifest path is a package's own, not a file inside one. */
function isPackageRoot(path: string, name: string) {
  return (
    path === `${name}/package.json` ||
    path.endsWith(`/node_modules/${name}/package.json`)
  )
}

/** Every installed `effect` and `@effect/*` package, wherever Bun nested it. */
async function effectCopies() {
  const globs = ['**/effect/package.json', '**/@effect/*/package.json']
  const found = await Promise.all(
    globs.map(async pattern =>
      Array.fromAsync(
        new Bun.Glob(pattern).scan({cwd: NODE_MODULES, followSymlinks: false})
      )
    )
  )
  const paths = found.flat()
  const copies = await Promise.all(
    paths.map(async path => {
      const manifest: Manifest = await Bun.file(join(NODE_MODULES, path)).json()
      return {path, name: manifest.name ?? '', version: manifest.version ?? ''}
    })
  )
  return copies.filter(
    (copy): copy is Copy =>
      (copy.name === 'effect' || copy.name.startsWith('@effect/')) &&
      isPackageRoot(copy.path, copy.name)
  )
}

/**
 * The OpenCode SDK and Plugin pin their own Effect packages, and a second copy
 * makes two Effect runtimes whose services, fibers and Schemas do not meet.
 */
const copies = await effectCopies()

test('one copy of effect is installed, at the version operator pins', async () => {
  const manifest: {dependencies: Record<string, string>} = await Bun.file(
    join(repo, 'package.json')
  ).json()
  expect(
    copies
      .filter(copy => copy.name === 'effect')
      .map(copy => `${copy.path}@${copy.version}`)
  ).toEqual([`effect/package.json@${manifest.dependencies.effect}`])
})

test('no @effect/* package is installed twice', () => {
  const names = copies.map(copy => copy.name)
  expect(names).toContain('@effect/platform-bun')
  const twice = copies.filter(
    copy => names.indexOf(copy.name) !== names.lastIndexOf(copy.name)
  )
  expect(twice.map(copy => `${copy.path}@${copy.version}`)).toEqual([])
})
