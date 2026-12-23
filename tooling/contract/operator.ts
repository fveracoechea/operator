import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

/** The operator checkout, whose `package.json` names the bin and the exports. */
export const REPO = resolve(import.meta.dir, '../..')

interface Manifest {
  version: string
  bin: {operator: string}
}

/** The manifest of this checkout, read fresh so a test never trusts a copy. */
export async function manifest(): Promise<Manifest> {
  return Bun.file(join(REPO, 'package.json')).json()
}

/** What one process run left behind. */
export interface Run {
  code: number
  stdout: string
  stderr: string
}

interface RunOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  stdin?: string
}

/**
 * Runs `operator` the way a Consumer Project does, through the file that
 * `bin.operator` names, so the test follows the bin wherever it moves.
 */
export async function operator(
  args: string[],
  options: RunOptions = {}
): Promise<Run> {
  const {bin} = await manifest()
  return spawn(['bun', join(REPO, bin.operator), ...args], options)
}

/** Runs any program to the end and keeps both of its streams. */
export async function spawn(
  argv: string[],
  options: RunOptions = {}
): Promise<Run> {
  const proc = Bun.spawn(argv, {
    cwd: options.cwd ?? tmpdir(),
    env: options.env ?? process.env,
    stdin:
      options.stdin === undefined
        ? 'ignore'
        : new TextEncoder().encode(options.stdin),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return {code, stdout, stderr}
}

/** A throwaway project holding `files`, outside this checkout. */
export async function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'operator-contract-'))
  await Promise.all(
    Object.entries(files).map(async ([path, text]) =>
      Bun.write(join(root, path), text)
    )
  )
  return root
}

/** Runs git in `root` with a fixed author, so a commit works on any machine. */
export async function git(root: string, ...args: string[]) {
  const result =
    await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false ${args}`
      .cwd(root)
      .quiet()
  return result.text()
}

/**
 * The lines a run printed, without the empty ones, since their words are free
 * text.
 */
export function printed(stdout: string) {
  return stdout.split('\n').filter(line => line.length > 0)
}

/**
 * The number of findings a check report counts in its last line, after the
 * blank line that ends the finding lines.
 */
export function findingCount(stdout: string) {
  const [, summary = ''] = stdout.split('\n\n')
  return Number(/\d+/.exec(summary)?.[0])
}

/**
 * The `file[:line]: rule` head of each finding line in a check report, since
 * the message after it is free text.
 */
export function findingHeads(stdout: string) {
  const [findings = ''] = stdout.split('\n\n')
  return findings
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => /^(?<head>\S+: [\w-]+): /.exec(line)?.groups?.head ?? line)
}
