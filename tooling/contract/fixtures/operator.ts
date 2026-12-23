import type {Run} from '../operator.ts'

import {join} from 'node:path'

import {REPO, spawn} from '../operator.ts'

export {project} from '../operator.ts'

export const repo = REPO

interface PackageJson {
  version: string
  bin: {operator: string}
  exports: Record<string, {default: string}>
}

export const packageJson: PackageJson = await Bun.file(
  join(repo, 'package.json')
).json()

/** The `bin.operator` path, relative to the repo, as `package.json` names it. */
export const binPath = packageJson.bin.operator.replace(/^\.\//, '')

export type Ran = Run

export interface OperatorInput {
  args: string[]
  stdin?: string
  cwd?: string
  env?: Record<string, string>
}

/** Runs the `operator` bin under Bun, the way the packed package's shebang does. */
export async function operator(input: OperatorInput): Promise<Ran> {
  const {args, stdin = '', cwd = repo, env = {}} = input
  return spawn(['bun', join(repo, binPath), ...args], {
    cwd,
    env: {...process.env, ...env},
    stdin,
  })
}

export type HookEventName = 'PreToolUse' | 'PostToolUse' | 'SessionEnd'

export interface HookEvent {
  hook_event_name: HookEventName | 'PostToolUseFailure'
  session_id: string
  tool_name?: string
  tool_input?: Record<string, string>
}

/** The decision a Hook's stdout carries: nothing, a denial or context. */
export type HookDecision = 'allow' | 'deny' | 'context'

/**
 * Reads one Hook answer, failing on any stdout that is not empty or exactly
 * one line of the deny or context shape.
 */
export function hookDecision(stdout: string): HookDecision {
  if (stdout === '') return 'allow'
  if (!stdout.endsWith('\n') || stdout.trimEnd().includes('\n'))
    throw new Error(`a Hook answer is one line: ${JSON.stringify(stdout)}`)
  const {hookSpecificOutput: output, ...rest} = JSON.parse(stdout)
  if (Object.keys(rest).length > 0)
    throw new Error(`unexpected Hook answer: ${stdout}`)
  if (
    output?.hookEventName === 'PreToolUse' &&
    output.permissionDecision === 'deny' &&
    typeof output.permissionDecisionReason === 'string' &&
    Object.keys(output).length === 3
  )
    return 'deny'
  if (
    output?.hookEventName === 'PostToolUse' &&
    typeof output.additionalContext === 'string' &&
    Object.keys(output).length === 2
  )
    return 'context'
  throw new Error(`unexpected Hook answer: ${stdout}`)
}

export interface RunHookInput {
  hook: string
  event: HookEvent
  dir: string
  env?: Record<string, string>
}

/** Runs one Hook on one event in `project`, as Claude Code does. */
export async function runHook(input: RunHookInput) {
  const {hook, event, dir, env = {}} = input
  const ran = await operator({
    args: ['claude-hooks', hook],
    stdin: JSON.stringify(event),
    cwd: dir,
    env: {CLAUDE_PROJECT_DIR: dir, ...env},
  })
  return {...ran, decision: hookDecision(ran.stdout)}
}
