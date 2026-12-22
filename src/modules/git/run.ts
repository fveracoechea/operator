import {Effect} from 'effect'

import {Subprocess} from '../../lib/subprocess.ts'
import {GitFailed} from './errors.ts'

export interface RunInput {
  readonly cwd: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly okCodes?: readonly number[]
}

/**
 * A diff that runs no command named by git config or `.gitattributes`, and
 * leaves non-ASCII paths unquoted.
 */
export const DIFF = [
  '-c',
  'core.quotePath=false',
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
]

/** Runs git, and fails on an exit code outside `okCodes`. */
export const run = Effect.fn('Git.run')(function* (input: RunInput) {
  const {cwd, args, env = {}, okCodes = [0]} = input
  const result = yield* Subprocess.run({cmd: ['git', ...args], cwd, env})
  if (!okCodes.includes(result.exitCode))
    return yield* new GitFailed({args, stderr: result.stderr})
  return result
})

/** Runs git, and gives its trimmed stdout. */
export const runLine = Effect.fn('Git.line')(function* (input: RunInput) {
  const result = yield* run(input)
  return result.stdout.trim()
})
