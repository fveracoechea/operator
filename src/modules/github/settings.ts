import type {RunResult} from '../../lib/subprocess.ts'

import {Context, Effect} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'

/**
 * One `gh` call: its arguments, the folder whose repo it reads, its stdin, and
 * the variables it runs with on top of operator's, such as its own `GH_TOKEN`.
 */
export interface GhInput {
  readonly cwd: string
  readonly args: readonly string[]
  readonly stdin?: string
  readonly env?: Readonly<Record<string, string>>
}

export type GhResult = RunResult

/** The exit code a shell gives a command it cannot find. */
export const NOT_FOUND = 127

function runGh(input: GhInput) {
  const {cwd, args, stdin, env} = input
  if (Bun.which('gh') === null)
    return Effect.succeed<GhResult>({
      exitCode: NOT_FOUND,
      stdout: '',
      stderr: 'gh is not installed, see https://cli.github.com',
    })
  return Subprocess.run({
    cmd: ['gh', ...args],
    cwd,
    ...(stdin === undefined ? {} : {stdin}),
    ...(env === undefined ? {} : {env}),
  })
}

/**
 * Runs `gh`, which reads its own token and the repo of `cwd`; a test swaps it
 * for canned answers, so no test calls GitHub.
 */
export const Gh = Context.Reference<
  (input: GhInput) => Effect.Effect<GhResult>
>('operator/modules/github/Gh', {defaultValue: () => runGh})
