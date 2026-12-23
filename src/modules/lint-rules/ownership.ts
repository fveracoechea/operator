import type {ProjectLayout} from './module-layout.ts'

import {readdirSync, statSync} from 'node:fs'
import {basename, dirname, join} from 'node:path'

import {contains, isTestFile, outsideModules} from './module-layout.ts'

/** The folders under a module root that own code, as absolute paths. */
export type Owners = ReadonlySet<string>

/** Code a module ships, which excludes declarations and tests. */
export function isProductionFile(path: string) {
  return /\.tsx?$/u.test(path) && !/\.d\.tsx?$/u.test(path) && !isTestFile(path)
}

function filesBelow(layout: ProjectLayout, directory: string): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap(item => {
    const path = join(directory, item.name)
    if (outsideModules(layout, path)) return []
    if (item.isDirectory()) return filesBelow(layout, path)
    return item.isFile() ? [path] : []
  })
}

/** One input to {@link ownersIn}: a Layout and absolute file paths. */
export interface OwnersInput {
  readonly layout: ProjectLayout
  readonly files: Iterable<string>
}

/**
 * Every folder under a module root that holds production code at any depth,
 * among `files`, so a module with no entry file yet still owns its files.
 */
export function ownersIn(input: OwnersInput): Owners {
  const {layout, files} = input
  const owners = new Set<string>()
  for (const file of files) {
    const root = layout.moduleRoots.find(
      candidate => file !== candidate && contains(candidate, file)
    )
    if (
      root === undefined ||
      outsideModules(layout, file) ||
      !isProductionFile(basename(file))
    )
      continue
    for (
      let owner = dirname(file);
      owner !== root && contains(root, owner);
      owner = dirname(owner)
    )
      owners.add(owner)
  }
  return owners
}

/** {@link ownersIn} over the files on disk below each module root. */
export function discoverOwners(layout: ProjectLayout): Owners {
  return ownersIn({
    layout,
    files: layout.moduleRoots.flatMap(root =>
      statSync(root, {throwIfNoEntry: false})?.isDirectory() === true
        ? filesBelow(layout, root)
        : []
    ),
  })
}

/**
 * Owners found once per Layout for the lifetime of a rule, since one oxlint
 * run reads a tree that does not change under it.
 */
export function ownersCache() {
  let key: string | undefined
  let owners: Owners = new Set()
  return (layout: ProjectLayout) => {
    const next = JSON.stringify(layout)
    if (next !== key) {
      owners = discoverOwners(layout)
      key = next
    }
    return owners
  }
}

/** The nearest folder above a file that owns code. */
export function ownerOf(path: string, owners: Owners) {
  for (
    let directory = dirname(path);
    directory !== dirname(directory);
    directory = dirname(directory)
  )
    if (owners.has(directory)) return directory
  return undefined
}

/** One import from `importer` to `target`, both absolute paths. */
export interface ImportEdge {
  readonly layout: ProjectLayout
  readonly owners: Owners
  readonly importer: string
  readonly target: string
}

/** The files any caller may import from a module or a sub-module. */
function isEntry(layout: ProjectLayout, path: string) {
  return [
    ...layout.objectEntries,
    ...layout.schemaEntries,
    ...layout.frameworkEntries,
  ].includes(basename(path))
}

/** The files of an ancestor that a sub-module may read: its Schemas and errors. */
function isSharedWithChildren(layout: ProjectLayout, path: string) {
  return [...layout.schemaEntries, 'errors.ts'].includes(basename(path))
}

/**
 * Whether an import reaches a file that is private to its owner: any file but
 * an entry, a child's entry from outside its parent, or an ancestor's file
 * other than its Schemas and errors, since imports point downward.
 */
export function isPrivateImport(edge: ImportEdge) {
  const {layout, owners, importer, target} = edge
  const to = ownerOf(target, owners)
  const from = ownerOf(importer, owners)
  if (to === undefined || from === to || outsideModules(layout, target))
    return false
  if (from !== undefined && contains(to, from))
    return !isSharedWithChildren(layout, target)
  if (!isEntry(layout, target)) return true
  const parent = ownerOf(to, owners)
  return (
    parent !== undefined &&
    from !== parent &&
    (from === undefined || dirname(from) !== parent)
  )
}
