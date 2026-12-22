import type {FolderEntry} from '../../lib/files.ts'

import {Effect, Option} from 'effect'
import {escape} from 'minimatch'

import {Files} from '../../lib/files.ts'

/** Folders Stryker always ignores, so the walk need not enter them. */
const SKIPPED = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  '.svelte-kit',
])

interface FolderInput {
  readonly folder: string
  readonly entries: readonly FolderEntry[]
}

interface WalkInput {
  readonly root: string
  readonly path: string
}

/**
 * A linked worktree's `.git` file names an admin folder with a `commondir`
 * file, which a submodule's git folder lacks.
 */
const isLinkedWorktree = Effect.fnUntraced(function* (input: FolderInput) {
  const {folder, entries} = input
  if (!entries.some(entry => entry.name === '.git' && entry.isFile))
    return false
  const text = yield* Files.readText(`${folder}/.git`)
  const gitdir = Option.getOrElse(text, () => '')
    .trim()
    .replace('gitdir: ', '')
  return yield* Files.exists(
    Files.resolve({root: folder, path: `${gitdir}/commondir`})
  )
})

/** Anchored to the project root, with any glob character escaped. */
function pattern(path: string) {
  return `/${escape(path, {magicalBraces: true})}`
}

const walk: (input: WalkInput) => Effect.Effect<readonly string[]> =
  Effect.fnUntraced(function* (input: WalkInput) {
    const {root, path} = input
    const folder = path === '' ? root : `${root}/${path}`
    const entries = yield* Files.entries(folder)
    if (path !== '' && (yield* isLinkedWorktree({folder, entries})))
      return [`${pattern(path)}/`]
    const found = yield* Effect.forEach(
      entries,
      entry => {
        const child = path === '' ? entry.name : `${path}/${entry.name}`
        if (entry.isFolder)
          return SKIPPED.has(entry.name)
            ? Effect.succeed([])
            : walk({root, path: child})
        if (entry.isFile) return Effect.succeed([])
        return Effect.map(Files.isFile(`${root}/${child}`), isFile =>
          isFile ? [] : [pattern(child)]
        )
      },
      {concurrency: 'unbounded'}
    )
    return found.flat()
  })

/**
 * Stryker `ignorePatterns` for each file Stryker cannot copy, which is a pipe,
 * socket, device or a link to a folder or to nothing, and each nested linked
 * worktree, keeping every regular file, since Bun loads `.env` files in a test
 * run.
 */
export const Sandbox = {
  ignores: Effect.fn('MutationTesting.sandboxIgnores')(function* (
    root: string
  ) {
    return yield* walk({root, path: ''})
  }),
}
