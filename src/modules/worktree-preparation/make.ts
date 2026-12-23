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

type CopyOutcome = 'copied' | 'kept' | 'refused'

interface CopiedPath {
  readonly path: string
  readonly outcome: CopyOutcome
}

interface PathsInput {
  readonly rows: readonly CopiedPath[]
  readonly outcome: CopyOutcome
}

/** Every env file in the tree, never one inside an installed dependency. */
const ENV_FILES = [':(glob)**/.env*', ':(exclude,glob)**/node_modules/**']

const INSTALL_TIMEOUT = '10 minutes'

const RUNNING_BUN = process.execPath

const git = Effect.fnUntraced(function* (input: GitInput) {
  const {cwd, args} = input
  const result = yield* Subprocess.run({cmd: ['git', ...args], cwd})
  if (result.exitCode !== 0)
    return yield* new PreparationFailed({
      worktree: cwd,
      reason: `git ${args.join(' ')} failed: ${result.stderr.trim()}`,
    })
  return result.stdout
})

const canonicalFolder = Effect.fnUntraced(function* (path: string) {
  if (!(yield* Files.isFolder(path)))
    return yield* new PreparationFailed({
      worktree: path,
      reason: 'the folder does not exist',
    })
  return yield* Files.canonical({root: path, path: '.'})
})

const controllerOf = Effect.fnUntraced(function* (worktree: string) {
  const commonDir = yield* git({
    cwd: worktree,
    args: ['rev-parse', '--path-format=absolute', '--git-common-dir'],
  }).pipe(Effect.map(text => text.trim()))
  const bare = yield* git({
    cwd: worktree,
    args: [`--git-dir=${commonDir}`, 'rev-parse', '--is-bare-repository'],
  })
  if (bare.trim() === 'true')
    return yield* new PreparationFailed({
      worktree,
      reason: 'its repo is bare, so it has no main checkout',
    })
  if (!commonDir.endsWith('/.git'))
    return yield* new PreparationFailed({
      worktree,
      reason: 'its git common dir is not the .git folder of a checkout',
    })
  const controller = yield* canonicalFolder(commonDir.slice(0, -'/.git'.length))
  if (controller === worktree)
    return yield* new PreparationFailed({
      worktree,
      reason: 'it is the main checkout of its repo, not a linked worktree',
    })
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

function pathsOf(input: PathsInput) {
  const {rows, outcome} = input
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
    copied: pathsOf({rows, outcome: 'copied'}),
    kept: pathsOf({rows, outcome: 'kept'}),
    refused: pathsOf({rows, outcome: 'refused'}),
  }
})

const install = Effect.fnUntraced(function* (worktree: string) {
  if (!(yield* Files.exists(`${worktree}/bun.lock`))) return false
  const result = yield* Subprocess.run({
    cmd: [RUNNING_BUN, 'install', '--frozen-lockfile'],
    cwd: worktree,
  }).pipe(
    Effect.timeoutOrElse({
      duration: INSTALL_TIMEOUT,
      orElse: () =>
        new PreparationFailed({
          worktree,
          reason: `bun install ran longer than ${INSTALL_TIMEOUT}`,
        }),
    })
  )
  if (result.exitCode !== 0)
    return yield* new PreparationFailed({
      worktree,
      reason: `bun install --frozen-lockfile exited ${result.exitCode}: ${result.stderr.trim()}`,
    })
  return true
})

export const make = Effect.sync(() => {
  const prepare = Effect.fn('WorktreePreparation.prepare')(function* (
    input: PrepareInput
  ) {
    const worktree = yield* canonicalFolder(input.worktree)
    const controller = yield* controllerOf(worktree)
    const files = yield* copyEnvFiles({controller, worktree})
    const installed = yield* install(worktree)
    return Preparation.make({worktree, controller, ...files, installed})
  })

  return {prepare} satisfies WorktreePreparationShape
})
