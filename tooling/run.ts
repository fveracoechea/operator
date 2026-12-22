import {repoRoot} from './skill-tree.ts'

export interface Result {
  code: number
  stdout: string
  stderr: string
}

/** Runs a command in the repo root and returns its result, failure included. */
export async function run(command: string[]): Promise<Result> {
  const child = Bun.spawn(command, {
    cwd: repoRoot,
    stdout: 'pipe',
    stderr: 'pipe',
  })

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])

  return {code, stdout: stdout.trim(), stderr: stderr.trim()}
}

/**
 * Runs a command and returns its stdout, throwing on a non-zero exit.
 *
 * @see tooling/README.md, section `run.ts`
 */
export async function runOrThrow(command: string[]): Promise<string> {
  const result = await run(command)

  if (result.code !== 0)
    throw new Error(
      `\`${command.join(' ')}\` exited ${result.code}.\n${result.stderr || result.stdout}`
    )

  return result.stdout
}

/** Runs a command, streaming its output straight through to this process. */
export async function runInherit(command: string[]): Promise<number> {
  const child = Bun.spawn(command, {
    cwd: repoRoot,
    stdout: 'inherit',
    stderr: 'inherit',
  })

  return await child.exited
}
