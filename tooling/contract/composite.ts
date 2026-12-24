import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {at, listOf, readYaml, ROOT, treeOf} from './yaml.ts'

export interface StepRun {
  exitCode: number | null
  stdout: string
  stderr: string
  outputs: Record<string, string>
}

/**
 * The value an action input takes when the caller passes `given`, as the
 * runner fills it: the passed value, else the declared default, else empty.
 */
function inputValue(
  action: string,
  name: string,
  given: Record<string, string>
) {
  const fallback = at(readYaml(action), 'inputs', name, 'default')
  return given[name] ?? (fallback === undefined ? '' : String(fallback))
}

/** The `id` of the step whose output an action output reads. */
export function stepOfOutput(action: string, output: string) {
  const value = String(at(readYaml(action), 'outputs', output, 'value'))
  return /\$\{\{\s*steps\.([\w-]+)\.outputs\.[\w-]+\s*\}\}/.exec(value)?.[1]
}

function parseOutputs(text: string) {
  return Object.fromEntries(
    text.split('\n').flatMap(line => {
      const match = /^([\w-]+)=(.*)$/.exec(line)
      return match ? [[match[1], match[2]]] : []
    })
  )
}

/**
 * One run of a composite action, where `action` is the action file as a repo
 * path, `steps` holds the outputs of earlier steps by step id, and `bin` is
 * prepended to PATH for fake programs.
 */
export interface Runner {
  action: string
  inputs?: Record<string, string>
  steps?: Record<string, Record<string, string>>
  workspace: string
  bin?: string
}

/**
 * Runs one step of a composite action the way the runner does: its
 * expressions filled in, its env set, under `bash -eo pipefail`, with a fresh
 * `GITHUB_OUTPUT`.
 */
export function runStep(id: string, runner: Runner): StepRun {
  const {action, inputs = {}, steps = {}, workspace, bin} = runner
  const temp = mkdtempSync(join(tmpdir(), 'operator-contract-step-'))
  const actionPath = join(ROOT, action, '..')
  function fill(text: string) {
    return text.replaceAll(
      /\$\{\{\s*([^}]+?)\s*\}\}/g,
      (_, expression: string) => {
        const input = /^inputs\.([\w-]+)$/.exec(expression)?.[1]
        if (input !== undefined) return inputValue(action, input, inputs)
        const output = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(expression)
        if (output) return steps[output[1] ?? '']?.[output[2] ?? ''] ?? ''
        const known: Record<string, string> = {
          'github.action_path': actionPath,
          'github.workspace': workspace,
          'runner.temp': temp,
        }
        return known[expression] ?? ''
      }
    )
  }
  const step = listOf(at(readYaml(action), 'runs', 'steps')).find(
    s => at(s, 'id') === id
  )
  const env = Object.fromEntries(
    Object.entries(treeOf(at(step, 'env'))).map(([key, value]) => [
      key,
      fill(String(value)),
    ])
  )
  const directory = at(step, 'working-directory')
  const output = join(temp, 'output')
  writeFileSync(output, '')
  const result = Bun.spawnSync(
    [
      'bash',
      '--noprofile',
      '--norc',
      '-eo',
      'pipefail',
      '-c',
      String(at(step, 'run')),
    ],
    {
      cwd: typeof directory === 'string' ? fill(directory) : workspace,
      env: {
        PATH: `${bin === undefined ? '' : `${bin}:`}${process.env.PATH ?? ''}`,
        HOME: process.env.HOME ?? temp,
        GITHUB_ACTION_PATH: actionPath,
        GITHUB_WORKSPACE: workspace,
        GITHUB_OUTPUT: output,
        RUNNER_TEMP: temp,
        ...env,
      },
    }
  )
  const outputs = parseOutputs(readFileSync(output, 'utf8'))
  rmSync(temp, {recursive: true, force: true})
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    outputs,
  }
}
