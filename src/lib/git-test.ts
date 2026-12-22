import {Effect} from 'effect'

import {Files} from './files.ts'
import {Subprocess} from './subprocess.ts'

export interface ShellInput {
  readonly cwd: string
  readonly script: string
}

const IDENTITY = [
  'git config user.email test@example.com',
  'git config user.name Test',
]

/** Runs a bash script in `cwd`, and dies on a non-zero exit with its stderr. */
const shell = Effect.fn('GitTest.shell')(function* (input: ShellInput) {
  const {cwd, script} = input
  const result = yield* Subprocess.run({cmd: ['bash', '-ec', script], cwd})
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return result.stdout.trim()
})

/**
 * Real git repos in temporary folders, removed when the test's Scope closes,
 * for the tests of modules that run git.
 */
export const GitTest = {
  shell,
  repo: Effect.fn('GitTest.repo')(function* (script: readonly string[]) {
    const cwd = yield* Files.tempFolder
    yield* shell({
      cwd,
      script: ['git init -q -b main', ...IDENTITY, ...script].join('\n'),
    })
    return cwd
  }),
  clone: Effect.fn('GitTest.clone')(function* (script: readonly string[]) {
    const folder = yield* Files.tempFolder
    yield* shell({
      cwd: folder,
      script: [
        'git init -q -b main origin',
        'cd origin',
        ...IDENTITY,
        ...script,
        'cd ..',
        'git clone -q origin clone',
      ].join('\n'),
    })
    const cwd = `${folder}/clone`
    yield* shell({cwd, script: IDENTITY.join('\n')})
    return cwd
  }),
}
