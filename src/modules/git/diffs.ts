import type {Sha} from './schemas.ts'

import {Effect} from 'effect'

import {parseAddedRanges} from './diff.ts'
import {DIFF, run} from './run.ts'

export interface AddedRangesInput {
  readonly cwd: string
  readonly from: Sha
  readonly to: Sha
}

export interface DiffInput {
  readonly cwd: string
  readonly from: Sha
  readonly to: Sha
  readonly paths?: readonly string[]
}

export interface DiffStatusInput {
  readonly cwd: string
  readonly from: Sha
  readonly to: Sha
  readonly paths: readonly string[]
}

export interface FileChange {
  readonly status: 'added' | 'modified' | 'deleted'
  readonly path: string
}

/** `git diff --name-status` letters, with no renames or copies asked for. */
const STATUSES: Readonly<Record<string, FileChange['status']>> = {
  A: 'added',
  D: 'deleted',
}

function pathspec(paths: readonly string[] | undefined) {
  return paths === undefined ? [] : ['--', ...paths]
}

/** What changed between two commits, as ranges, names, statuses or a patch. */
export const Diffs = {
  addedRanges: Effect.fn('Git.addedRanges')(function* (
    input: AddedRangesInput
  ) {
    const {cwd, from, to} = input
    const result = yield* run({
      cwd,
      args: [...DIFF, '-U0', '--diff-filter=d', from, to],
    })
    return parseAddedRanges(result.stdout)
  }),

  diffNames: Effect.fn('Git.diffNames')(function* (input: DiffInput) {
    const {cwd, from, to, paths} = input
    const result = yield* run({
      cwd,
      args: [
        ...DIFF,
        '-z',
        '--name-only',
        '--no-renames',
        from,
        to,
        ...pathspec(paths),
      ],
    })
    return result.stdout.split('\0').filter(Boolean)
  }),

  diff: Effect.fn('Git.diff')(function* (input: DiffInput) {
    const {cwd, from, to, paths} = input
    const result = yield* run({
      cwd,
      args: [...DIFF, '--no-renames', from, to, ...pathspec(paths)],
    })
    return result.stdout
  }),

  diffStatus: Effect.fn('Git.diffStatus')(function* (input: DiffStatusInput) {
    const {cwd, from, to, paths} = input
    const result = yield* run({
      cwd,
      args: [
        ...DIFF,
        '-z',
        '--name-status',
        '--no-renames',
        from,
        to,
        ...pathspec(paths),
      ],
    })
    const fields = result.stdout.split('\0').filter(Boolean)
    return fields.flatMap((field, index): FileChange[] => {
      const path = fields[index + 1]
      if (index % 2 === 1 || path === undefined) return []
      return [{status: STATUSES[field] ?? 'modified', path}]
    })
  }),
}
