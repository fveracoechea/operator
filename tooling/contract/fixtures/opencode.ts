import {mkdirSync, mkdtempSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename, dirname, join} from 'node:path'

import {mockProvider} from './mock-provider.ts'
import {packageJson, repo} from './operator.ts'

const PACK_PREFIX = 'operator-contract-pack-'

/** `opencode --version`, or nothing when no OpenCode is on PATH. */
export async function installedOpencode() {
  try {
    const proc = Bun.spawn(['opencode', '--version'], {
      stdout: 'pipe',
      stderr: 'ignore',
    })
    const [out, code] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ])
    return code === 0 ? out.trim() : undefined
  } catch {
    return undefined
  }
}

/**
 * The packed package, written into a new directory that also holds the
 * OpenCode cache every session of it shares, which `unpack` removes.
 */
export async function pack() {
  const into = mkdtempSync(join(tmpdir(), PACK_PREFIX))
  const proc = Bun.spawn(
    ['bun', 'pm', 'pack', '--ignore-scripts', '--destination', into],
    {cwd: repo, stdout: 'pipe', stderr: 'pipe'}
  )
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0) throw new Error(`bun pm pack failed: ${stderr}`)
  return join(into, `fveracoechea-operator-${packageJson.version}.tgz`)
}

/**
 * Removes what `pack` wrote: the tarball and the cache beside it, over a
 * gigabyte, off the event loop so a test timeout can still fire meanwhile.
 *
 * @see tooling/README.md, section `contract/fixtures/opencode.ts`
 */
export async function unpack(tarball: string) {
  const into = dirname(tarball)
  if (!basename(into).startsWith(PACK_PREFIX)) return
  await rm(into, {recursive: true, force: true})
}

/**
 * The XDG cache of every session of one tarball, since OpenCode installs a
 * `plugins` entry's dependencies from the registry into it, and a fresh cache
 * per session wrote them all again each time and slowed every test on a busy
 * machine past its timeout.
 */
function sharedCache(tarball: string) {
  return join(dirname(tarball), 'cache')
}

export interface ToolCall {
  id: string
  tool: string
  args: Record<string, unknown>
}

/** The PATH entries `bun run` adds, which a consumer's OpenCode never has. */
const BUN_RUN_PATH = /\/bun-node-[^/]+$|\/node_modules\/\.bin$/

/**
 * A HOME of its own and only the system variables, so OpenCode reads no
 * config, skill or provider key of the machine, and `PWD` names the project.
 */
function isolatedEnv(dir: string, home: string, cache: string) {
  const system = ['TMPDIR', 'LANG', 'TERM'].flatMap(name => {
    const value = process.env[name]
    return value === undefined ? [] : [[name, value]]
  })
  return {
    ...Object.fromEntries(system),
    PATH: (process.env.PATH ?? '')
      .split(':')
      .filter(entry => !BUN_RUN_PATH.test(entry))
      .join(':'),
    PWD: dir,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: cache,
    XDG_STATE_HOME: join(home, '.local', 'state'),
    MOCK_API_KEY: 'x',
  }
}

async function writeFiles(dir: string, files: Record<string, string>) {
  await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      mkdirSync(dirname(join(dir, path)), {recursive: true})
      await Bun.write(join(dir, path), text)
    })
  )
}

interface OpencodeConfigInput {
  tarball: string
  baseURL: string
  options?: unknown
}

async function opencodeConfig(dir: string, input: OpencodeConfigInput) {
  const {tarball, baseURL, options} = input
  const spec = `@fveracoechea/operator@file:${tarball}`
  await Bun.write(
    join(dir, 'opencode.json'),
    JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      plugins: [options === undefined ? spec : {package: spec, options}],
      providers: {
        mock: {
          package: '@opencode/ai/providers/openai-compatible',
          name: 'Mock',
          env: ['MOCK_API_KEY'],
          settings: {baseURL},
          models: {'mock-model': {name: 'Mock Model'}},
        },
      },
    })
  )
}

export interface SessionInput {
  tarball: string
  calls: ToolCall[]
  files?: Record<string, string>
  options?: unknown
  agent?: string
  onRequest?: (body: string) => void
}

/**
 * One `opencode run` in a new consumer project holding `files`, with the
 * packed plugin in its `plugins` entry, in which the model asks for every
 * call at once, answering the tool result OpenCode handed back for each.
 */
export async function session(input: SessionInput) {
  const {tarball, calls, files = {}, options, agent, onRequest} = input
  const dir = mkdtempSync(join(tmpdir(), 'operator-contract-oc-project-'))
  const home = mkdtempSync(join(tmpdir(), 'operator-contract-oc-home-'))
  const mock = mockProvider(calls, onRequest)
  try {
    await writeFiles(dir, {
      'package.json': '{"name":"consumer","type":"module","private":true}\n',
      ...files,
    })
    await opencodeConfig(dir, {tarball, baseURL: mock.baseURL, options})
    const proc = Bun.spawn(
      [
        'opencode',
        'run',
        '--standalone',
        '--model',
        'mock/mock-model',
        ...(agent === undefined ? [] : ['--agent', agent]),
        'go',
      ],
      {
        cwd: dir,
        env: isolatedEnv(dir, home, sharedCache(tarball)),
        stdout: 'pipe',
        stderr: 'pipe',
      }
    )
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    const {results} = mock
    const missing = calls.filter(({id}) => !results.has(id))
    if (missing.length > 0)
      throw new Error(
        `OpenCode answered no tool result for ${missing.map(c => c.id).join(', ')}:\n${stdout}${stderr}`
      )
    return results
  } finally {
    mock.stop()
    await Promise.all(
      [home, dir].map(path => rm(path, {recursive: true, force: true}))
    )
  }
}

export type PluginDecision = 'allow' | 'deny' | 'context'

function rejected(result: string) {
  try {
    return JSON.parse(result)?.error?.type === 'permission.rejected'
  } catch {
    return false
  }
}

function lineCount(text: string) {
  return text.trim().split('\n').length
}

export interface PluginDecisionInput {
  result: string
  control?: string
}

/**
 * What the Plugin decided for one call, read from the tool result alone: a
 * permission rejection is a denial, and an edit result longer than the result
 * of a clean `control` edit carries a finding appended for the agent.
 */
export function pluginDecision(input: PluginDecisionInput): PluginDecision {
  const {result, control} = input
  if (rejected(result)) return 'deny'
  if (control === undefined) return 'allow'
  return lineCount(result) > lineCount(control) ? 'context' : 'allow'
}
