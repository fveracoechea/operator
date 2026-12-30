import type {Sha as ShaType} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'
import {parseAddedRanges} from './diff.ts'
import {GitFailed} from './errors.ts'
import {Sha} from './schemas.ts'

/** A commit or a tree, diffed against the files in the working tree. */
export interface ChangedInput {
  readonly cwd: string
  readonly from: ShaType
}

export interface UntrackedInput {
  readonly cwd: string
}

export interface IsAncestorInput {
  readonly cwd: string
  readonly ancestor: ShaType
  readonly head: ShaType
}

export interface MergeTreeInput {
  readonly cwd: string
  readonly ours: ShaType
  readonly theirs: ShaType
}

interface RunInput {
  readonly cwd: string
  readonly args: readonly string[]
  readonly okCodes?: readonly number[]
}

/** `merge-base --is-ancestor` and `merge-tree` exit 1 for no and for a conflict. */
const NO = 1

/**
 * A diff that runs no command named by git config or `.gitattributes`, names
 * paths from the folder it runs in, and keeps the `a/` and `b/` prefixes
 * whatever `diff.noprefix` says.
 */
const DIFF = [
  '-c',
  'core.quotePath=false',
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--relative',
  '--src-prefix=a/',
  '--dst-prefix=b/',
]

const git = Effect.fn('Git.run')(function* (input: RunInput) {
  const {cwd, args, okCodes = [0]} = input
  const result = yield* Subprocess.run({cmd: ['git', ...args], cwd})
  if (!okCodes.includes(result.exitCode))
    return yield* new GitFailed({args, stderr: result.stderr})
  return result
})

function names(output: string) {
  return output.split('\0').filter(Boolean)
}

/**
 * What the files in a working tree hold against a commit, committed, staged or
 * not, as `operator mutate --since` reads them.
 */
export const WorkingTree = {
  changedRanges: Effect.fn('Git.changedRanges')(function* (
    input: ChangedInput
  ) {
    const {cwd, from} = input
    const result = yield* git({
      cwd,
      args: [...DIFF, '-U0', '--find-renames', from],
    })
    return parseAddedRanges(result.stdout)
  }),
  changedNames: Effect.fn('Git.changedNames')(function* (input: ChangedInput) {
    const {cwd, from} = input
    const result = yield* git({
      cwd,
      args: [...DIFF, '-z', '--name-only', '--no-renames', from],
    })
    return names(result.stdout)
  }),
  untracked: Effect.fn('Git.untracked')(function* (input: UntrackedInput) {
    const {cwd} = input
    const result = yield* git({
      cwd,
      args: [
        '-c',
        'core.quotePath=false',
        'ls-files',
        '-z',
        '--others',
        '--exclude-standard',
      ],
    })
    return names(result.stdout)
  }),
  isAncestor: Effect.fn('Git.isAncestor')(function* (input: IsAncestorInput) {
    const {cwd, ancestor, head} = input
    const result = yield* git({
      cwd,
      args: ['merge-base', '--is-ancestor', ancestor, head],
      okCodes: [0, NO],
    })
    return result.exitCode === 0
  }),
  mergeTree: Effect.fn('Git.mergeTree')(function* (input: MergeTreeInput) {
    const {cwd, ours, theirs} = input
    const result = yield* git({
      cwd,
      args: ['merge-tree', '--write-tree', ours, theirs],
      okCodes: [0, NO],
    })
    return result.exitCode === NO
      ? Option.none<ShaType>()
      : Option.some(Sha.make(result.stdout.trim()))
  }),
}
