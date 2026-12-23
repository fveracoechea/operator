import type {FileRanges} from '../git/main.ts'

import {Match} from 'effect'

import {Scope} from './schemas.ts'

const SOURCE = /\.(?:[cm]?[jt]sx?|css)$/u

const GENERATED = /\.gen\./u

/** The files Judge reads in one session, fixed in code rather than a setting. */
const BATCH_SIZE = 10

/** A source file Comment Sicko may clean, so not a generated one. */
export function isCleanable(path: string) {
  return SOURCE.test(path) && !GENERATED.test(path)
}

export interface OutsideInput {
  readonly paths: readonly string[]
  readonly vendored: readonly string[]
}

/**
 * The cleanable paths outside the folders a project lists as vendored, and
 * how many cleanable paths lie inside one.
 */
export function outsideVendored(input: OutsideInput) {
  const folders = input.vendored.map(folder =>
    folder.endsWith('/') ? folder : `${folder}/`
  )
  const cleanable = input.paths.filter(path => isCleanable(path))
  const paths = cleanable.filter(
    path => !folders.some(folder => path.startsWith(folder))
  )
  return {paths: new Set(paths), left: cleanable.length - paths.length}
}

/** The given added lines of every cleanable file. */
export function scopeOf(files: readonly FileRanges[]): Scope {
  return Scope.cases.Diff.make({
    files: files.filter(({path}) => isCleanable(path)),
  })
}

/** The paths of a scope's files. */
export function pathsOf(scope: Scope) {
  return Match.valueTags(scope, {
    Diff: ({files}) => files.map(({path}) => path),
    Sweep: ({paths}) => paths,
  })
}

/**
 * One Judge session per batch: a sweep in batches of `BATCH_SIZE` files, a diff
 * whole, and an empty scope in none.
 */
export function batchesOf(scope: Scope): readonly Scope[] {
  if (pathsOf(scope).length === 0) return []
  return Match.valueTags(scope, {
    Diff: diff => [diff],
    Sweep: ({paths}) =>
      Array.from({length: Math.ceil(paths.length / BATCH_SIZE)}, (_, index) =>
        Scope.cases.Sweep.make({
          paths: paths.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
        })
      ),
  })
}
