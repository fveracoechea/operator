import type {WorktreePreparationShape} from './main.ts'

import {Effect} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {PreparationFailed} from './errors.ts'
import {Preparation} from './schemas.ts'

/** The worktree Herdr or `git worktree add` just made, at any path to it. */
export interface PrepareInput {
  readonly worktree: string
}

interface GitInput {
  readonly cwd: string
  readonly args: readonly string[]
}

interface CheckoutsInput {
  readonly controller: string
  readonly worktree: string
}

interface CopyInput extends CheckoutsInput {
  readonly path: string
}

type Copied = 'copied' | 'kept' | 'refused'

interface CopiedPath {
  readonly path: string
  readonly outcome: Copied
}

/** Every env file in the tree, never one inside an installed dependency. */
const ENV_FILES = [':(glob)**/.env*', ':(exclude,glob)**/node_modules/**']

/** An install of a large project on a cold cache still ends well within this. */
const INSTALL_TIMEOUT = '10 minutes'

function failed(worktree: string, reason: string) {
  return new PreparationFailed({worktree, reason})
}

const git = Effect.fnUntraced(function* (input: GitInput) {
  const {cwd, args} = input
  const result = yield* Subprocess.run({cmd: ['git', ...args], cwd})
  if (result.exitCode !== 0)
    return yield* failed(
      cwd,
      `git ${args.join(' ')} failed: ${result.stderr.trim()}`
    )
  return result.stdout
})

const real = Effect.fnUntraced(function* (path: string) {
  if (!(yield* Files.isFolder(path)))
    return yield* failed(path, 'the folder does not exist')
  return yield* Files.canonical({root: path, path: '.'})
})

/**
 * The main worktree of the repo whose git common dir the worktree shares,
 * which `git worktree list` always lists first, and a bare repo has none.
 */
const controllerOf = Effect.fnUntraced(function* (worktree: string) {
  const listed = yield* git({
    cwd: worktree,
    args: ['worktree', 'list', '--porcelain'],
  })
  const [main = ''] = listed.split('\n\n')
  const lines = main.split('\n')
  const path = lines.find(line => line.startsWith('worktree '))
  if (path === undefined || lines.includes('bare'))
    return yield* failed(worktree, 'its repo has no main checkout')
  const controller = yield* real(path.slice('worktree '.length))
  if (controller === worktree)
    return yield* failed(
      worktree,
      'it is the main checkout of its repo, not a linked worktree'
    )
  return controller
})

/** A linked env file brings its content, and a pipe or a folder is refused. */
const copyOne = Effect.fnUntraced(function* (input: CopyInput) {
  const {controller, worktree, path} = input
  const from = `${controller}/${path}`
  if (!(yield* Files.isFile(from)))
    return {path, outcome: 'refused'} satisfies CopiedPath
  const copied = yield* Files.copyNew({from, to: `${worktree}/${path}`})
  return {path, outcome: copied ? 'copied' : 'kept'} satisfies CopiedPath
})

function pathsOf(rows: readonly CopiedPath[], outcome: Copied) {
  return rows.filter(row => row.outcome === outcome).map(row => row.path)
}

const copyEnvFiles = Effect.fnUntraced(function* (input: CheckoutsInput) {
  const {controller, worktree} = input
  const listed = yield* git({
    cwd: controller,
    args: [
      'ls-files',
      '-z',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--',
      ...ENV_FILES,
    ],
  })
  const paths = listed
    .split('\0')
    .filter(path => path !== '')
    .toSorted()
  const rows = yield* Effect.forEach(
    paths,
    path => copyOne({controller, worktree, path}),
    {concurrency: 1}
  )
  return {
    copied: pathsOf(rows, 'copied'),
    kept: pathsOf(rows, 'kept'),
    refused: pathsOf(rows, 'refused'),
  }
})

/** Runs the Bun that runs operator, so a plugin hook needs no Bun on PATH. */
const install = Effect.fnUntraced(function* (worktree: string) {
  if (!(yield* Files.exists(`${worktree}/bun.lock`))) return false
  const result = yield* Subprocess.run({
    cmd: [process.execPath, 'install', '--frozen-lockfile'],
    cwd: worktree,
  }).pipe(
    Effect.timeoutOrElse({
      duration: INSTALL_TIMEOUT,
      orElse: () =>
        failed(worktree, `bun install ran longer than ${INSTALL_TIMEOUT}`),
    })
  )
  if (result.exitCode !== 0)
    return yield* failed(
      worktree,
      `bun install --frozen-lockfile exited ${result.exitCode}: ${result.stderr.trim()}`
    )
  return true
})

export const make = Effect.sync(() => {
  const prepare = Effect.fn('WorktreePreparation.prepare')(function* (
    input: PrepareInput
  ) {
    const worktree = yield* real(input.worktree)
    const controller = yield* controllerOf(worktree)
    const files = yield* copyEnvFiles({controller, worktree})
    const installed = yield* install(worktree)
    return Preparation.make({worktree, controller, ...files, installed})
  })

  return {prepare} satisfies WorktreePreparationShape
})
