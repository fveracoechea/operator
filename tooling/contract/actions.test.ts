import {afterEach, expect, test} from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join} from 'node:path'

import {runStep, stepOfOutput} from './composite.ts'
import {at, readYaml, ROOT, treeOf} from './yaml.ts'

const DRIFT = '.github/actions/oxlint-drift/action.yml'
const SYNC = '.github/actions/sync-skills/action.yml'

const scratch: string[] = []
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'operator-contract-'))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of scratch.splice(0))
    rmSync(dir, {recursive: true, force: true})
})

/** Each input's default, or `required` for an input with none. */
function inputsOf(action: string) {
  return Object.fromEntries(
    Object.entries(treeOf(readYaml(action).inputs)).map(([name, input]) => [
      name,
      at(input, 'default') ??
        (at(input, 'required') === true ? 'required' : ''),
    ])
  )
}

function outputsOf(action: string) {
  return Object.keys(treeOf(readYaml(action).outputs))
}

test.each([DRIFT, SYNC])(
  '%s is a composite action, so it needs no secrets block',
  action => {
    expect(at(readYaml(action), 'runs', 'using')).toBe('composite')
  }
)

test('the oxlint-drift action keeps its inputs, their defaults and its outcome output', () => {
  expect(inputsOf(DRIFT)).toMatchObject({
    'anthropic-api-key': '',
    token: 'required',
    'minor-drift-threshold': '5',
  })
  expect(outputsOf(DRIFT)).toContain('outcome')
})

test.each([DRIFT, SYNC])('%s requires no input but its token', action => {
  const required = Object.entries(inputsOf(action))
    .filter(([, value]) => value === 'required')
    .map(([name]) => name)
  expect(required).toEqual(['token'])
})

/** A `bun` that records its arguments and exits with `code`. */
function fakeBun(code: number) {
  const bin = tempDir()
  const args = join(bin, 'args.txt')
  writeFileSync(
    join(bin, 'bun'),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > '${args}'\nexit ${code}\n`
  )
  chmodSync(join(bin, 'bun'), 0o755)
  return {bin, args: () => readFileSync(args, 'utf8').split('\n')}
}

function drift(code: number, inputs: Record<string, string> = {}) {
  const bun = fakeBun(code)
  const workspace = tempDir()
  const step = stepOfOutput(DRIFT, 'outcome') ?? ''
  const run = runStep(step, {
    action: DRIFT,
    inputs: {token: 'fake-token', ...inputs},
    steps: {operator: {root: ROOT}},
    workspace,
    bin: bun.bin,
  })
  return {...run, args: bun.args(), workspace}
}

test.each([
  [0, 'ok'],
  [4, 'fail'],
  [5, 'warn'],
])('a lint-drift exit of %i is the outcome %s', (code, outcome) => {
  const {exitCode, outputs} = drift(code)
  expect(exitCode).toBe(0)
  expect(outputs.outcome).toBe(outcome)
})

test.each([2, 3])(
  'a lint-drift exit of %i fails the action with no outcome',
  code => {
    const {exitCode, outputs} = drift(code)
    expect(exitCode).not.toBe(0)
    expect(outputs.outcome).toBeUndefined()
  }
)

test("the outcome comes from lint-drift run on the caller's workspace with the caller's threshold", () => {
  const {args, workspace} = drift(0, {'minor-drift-threshold': '7'})
  expect(args).toContain('lint-drift')
  expect(args[args.indexOf('--project') + 1]).toBe(workspace)
  expect(args[args.indexOf('--minor-threshold') + 1]).toBe('7')
})

test('the sync-skills action keeps its inputs, their defaults and its outputs', () => {
  expect(inputsOf(SYNC)).toMatchObject({
    agents: 'claude-code,opencode',
    branch: 'chore/operator-skills',
    labels: '',
    reviewers: '',
    skip: '',
    token: 'required',
  })
  expect(outputsOf(SYNC)).toEqual(
    expect.arrayContaining(['changed', 'added', 'updated', 'removed'])
  )
})

/** Every directory under `skills/` that holds a SKILL.md, by its name. */
function publishedSkills() {
  return new Map(
    [...new Bun.Glob('skills/**/SKILL.md').scanSync({cwd: ROOT})].map(path => [
      basename(dirname(path)),
      join(ROOT, path),
    ])
  )
}

function sync(inputs: Record<string, string> = {}) {
  const workspace = tempDir()
  const step = stepOfOutput(SYNC, 'changed') ?? ''
  const run = runStep(step, {
    action: SYNC,
    inputs: {token: 'fake-token', ...inputs},
    workspace,
  })
  return {...run, workspace}
}

test('sync-skills copies each skill under skills/, at any depth, flat into the folder of each agent, marked as managed', () => {
  const published = publishedSkills()
  const {exitCode, outputs, workspace} = sync()
  expect(exitCode).toBe(0)
  expect(published.size).toBeGreaterThan(0)
  expect(outputs.changed).toBe('true')
  expect(outputs.added?.split(',')).toEqual([...published.keys()].sort())
  for (const folder of ['.claude/skills', '.agents/skills']) {
    const copied = readdirSync(join(workspace, folder)).sort()
    expect(copied).toEqual([...published.keys()].sort())
    for (const [name, skill] of published) {
      expect(
        readFileSync(join(workspace, folder, name, 'SKILL.md'), 'utf8')
      ).toBe(readFileSync(skill, 'utf8'))
      expect(
        existsSync(join(workspace, folder, name, '.operator-managed'))
      ).toBe(true)
    }
  }
})

test('sync-skills writes only the folders of the agents it is given, and leaves a skipped skill out', () => {
  const [skipped = ''] = publishedSkills().keys()
  const {workspace, outputs} = sync({agents: 'opencode', skip: skipped})
  expect(existsSync(join(workspace, '.claude'))).toBe(false)
  expect(readdirSync(join(workspace, '.agents/skills'))).not.toContain(skipped)
  expect(outputs.added?.split(',')).not.toContain(skipped)
})
