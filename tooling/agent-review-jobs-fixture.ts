import {afterAll} from 'bun:test'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {repoRoot} from './skill-tree.ts'

export function at(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (node, key) =>
      typeof node === 'object' && node !== null && key in node
        ? (node as Record<string, unknown>)[key]
        : undefined,
    value
  )
}

const temps: string[] = []

export function temp(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of temps) rmSync(dir, {recursive: true, force: true})
})

export function sh(cwd: string, script: string) {
  const result = Bun.spawnSync(['bash', '-ec', script], {cwd})
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  return result.stdout.toString().trim()
}

export function manifest(version: string) {
  return JSON.stringify({name: '@fveracoechea/operator', version})
}

/**
 * What one action script left, where `temp` is the step's RUNNER_TEMP, in which
 * fakes write what they saw.
 */
export interface Script {
  readonly exitCode: number
  readonly stdout: string
  readonly outputs: Record<string, string>
  readonly temp: string
}

export interface ScriptInput {
  readonly script: string
  readonly cwd: string
  readonly env: Record<string, string>
  readonly bin?: string
}

/** Runs one action script as its step does, with a fresh GITHUB_OUTPUT. */
export async function runScript(input: ScriptInput): Promise<Script> {
  const {script, cwd, env, bin} = input
  const dir = temp('operator-step-')
  const output = join(dir, 'output.txt')
  writeFileSync(output, '')
  const child = Bun.spawn(['bash', join(repoRoot, script)], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PATH: bin === undefined ? process.env.PATH : `${bin}:${process.env.PATH}`,
      HOME: dir,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
      ...env,
    },
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  const outputs: Record<string, string> = {}
  for (const line of readFileSync(output, 'utf8').split('\n')) {
    const match = /^([\w-]+)=(.*)$/.exec(line)
    if (match?.[1] !== undefined) outputs[match[1]] = match[2] ?? ''
  }
  return {exitCode, stdout: stdout + stderr, outputs, temp: dir}
}

/** A folder of fake programs, each a bash script. */
export function fakes(programs: Record<string, string>) {
  const bin = temp('operator-bin-')
  for (const [name, body] of Object.entries(programs)) {
    const path = join(bin, name)
    writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`)
    Bun.spawnSync(['chmod', '+x', path])
  }
  return bin
}

export function checkout(edit: boolean) {
  const cwd = temp('operator-pull-')
  const remote = temp('operator-pull-remote-')
  sh(
    cwd,
    [
      'git init -q -b main',
      'git config user.email test@example.com',
      'git config user.name Test',
      'mkdir -p .github/workflows',
      "printf 'name: Agent review\\n' > .github/workflows/agent-review.yml",
      'printf \'{"mutation-testing": true, "mutation-install": "bun i"}\' > .github/agent-review.json',
      'git add -A',
      'git commit -q -m base',
      `git init -q --bare ${remote}`,
      `git remote add origin ${remote}`,
      'git push -q origin main',
      'git fetch -q origin',
      'git switch -q -c feature',
      "printf 'x\\n' > a.ts",
      ...(edit
        ? ["printf 'name: Mine\\n' > .github/workflows/agent-review.yml"]
        : []),
      'git add -A',
      'git commit -q -m feature',
    ].join('\n')
  )
  return {
    cwd,
    base: sh(cwd, 'git rev-parse main'),
    head: sh(cwd, 'git rev-parse HEAD'),
  }
}
