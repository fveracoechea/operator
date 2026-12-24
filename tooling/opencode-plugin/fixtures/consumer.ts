import {mkdirSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'

const repo = resolve(import.meta.dir, '../../..')

const PACK_PREFIX = 'operator-oc-pack-'

export async function recommendedFormatter() {
  const guide = await Bun.file(join(repo, 'docs/opencode-setup.md')).text()
  const example = /```json\n(?<body>[\s\S]*?)```/u.exec(guide)?.groups?.body
  if (!example)
    throw new Error('Missing OpenCode config in docs/opencode-setup.md')
  const config: {
    formatter: {oxfmt: {command: string[]; extensions: string[]}}
  } = JSON.parse(example)
  return config.formatter.oxfmt
}

/**
 * The packed plugin tarball, in a new directory that also holds the OpenCode
 * cache every run of it shares, which `unpack` removes.
 */
export async function pack() {
  const into = mkdtempSync(join(tmpdir(), PACK_PREFIX))
  const proc = Bun.spawn(
    ['bun', 'pm', 'pack', '--ignore-scripts', '--destination', into],
    {
      cwd: repo,
      stdout: 'pipe',
      stderr: 'pipe',
    }
  )
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0) throw new Error(`bun pm pack failed: ${stderr}`)

  const {version} = await Bun.file(join(repo, 'package.json')).json()
  return join(into, `fveracoechea-operator-${version}.tgz`)
}

/**
 * Removes what `pack` wrote, the tarball and the cache beside it, and leaves
 * any other path alone, since after a failed `pack` the tarball is still `''`,
 * whose folder is the working directory.
 */
export function unpack(tarball: string) {
  const into = dirname(tarball)
  if (!basename(into).startsWith(PACK_PREFIX)) return
  rmSync(into, {recursive: true, force: true})
}

/**
 * The XDG cache of every run of one tarball, since OpenCode installs a
 * `plugins` entry's dependencies from the registry into it, and a fresh cache
 * per run wrote them all again each time and slowed every test on a busy
 * machine past its timeout.
 */
function sharedCache(tarball: string) {
  return join(dirname(tarball), 'cache')
}

/** Where one run starts: the consumer, a HOME of its own, and the tarball. */
export interface RunPlace {
  dir: string
  home: string
  tarball: string
}

/**
 * How one consumer wires the plugin and what else its run needs: `plugins`
 * names the package in `opencode.json`, a `file:` spec that OpenCode installs
 * with npm into its own cache, `shim` re-exports the project's copy from
 * `.opencode/plugins/` and can pass no options, and a gpt `model` makes
 * OpenCode offer `patch` instead of `edit` and `write`.
 */
export interface Setup {
  wiring?: 'plugins' | 'shim'
  options?: Record<string, unknown>
  packages?: readonly string[]
  model?: string
  agent?: string
}

/**
 * A consumer project in `dir` with the packed plugin wired as `setup` says,
 * and the probe plugin that records each permission check beside it.
 */
export async function consumer(
  dir: string,
  tarball: string,
  port: number,
  setup: Setup
) {
  const {wiring = 'plugins', options, packages = [], model} = setup
  mkdirSync(join(dir, '.opencode', 'plugins'), {recursive: true})

  await Bun.write(
    join(dir, 'package.json'),
    '{"name":"consumer","type":"module","private":true}\n'
  )
  await Bun.write(
    join(dir, '.opencode', 'plugins', 'probe.ts'),
    Bun.file(join(repo, 'tooling/opencode-plugin/fixtures/probe-plugin.ts'))
  )
  if (wiring === 'shim')
    await Bun.write(
      join(dir, '.opencode', 'plugins', 'operator.ts'),
      'export {default} from "@fveracoechea/operator/opencode"\n'
    )
  const spec = `@fveracoechea/operator@file:${tarball}`
  const entry = options ? {package: spec, options} : spec
  await Bun.write(
    join(dir, 'opencode.json'),
    JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      ...(wiring === 'plugins' ? {plugins: [entry]} : {}),
      providers: {
        mock: {
          package: '@opencode/ai/providers/openai-compatible',
          name: 'Mock',
          env: ['MOCK_API_KEY'],
          settings: {baseURL: `http://localhost:${port}/v1`},
          models: {[model ?? 'mock-model']: {name: 'Mock Model'}},
        },
      },
    })
  )

  const installed = wiring === 'shim' ? [tarball, ...packages] : packages
  if (installed.length === 0) return
  const install = Bun.spawn(
    ['bun', 'add', '--dev', '--exact', ...installed, '--ignore-scripts'],
    {
      cwd: dir,
      stdout: 'pipe',
      stderr: 'pipe',
    }
  )
  const [stderr, code] = await Promise.all([
    new Response(install.stderr).text(),
    install.exited,
  ])
  if (code !== 0) throw new Error(`bun add failed: ${stderr}`)
}

/**
 * The mock writes its port once it listens, so the consumer can name it, and
 * the wait allows 30 seconds because on a loaded machine its start took over 5.
 */
export async function waitForPort(
  file: string,
  attempts = 600
): Promise<number> {
  const handle = Bun.file(file)
  if (await handle.exists()) {
    const port = Number((await handle.text()).trim())
    if (port > 0) return port
  }
  if (attempts <= 0) throw new Error(`the mock provider never wrote ${file}`)
  await Bun.sleep(50)
  return waitForPort(file, attempts - 1)
}

/**
 * The PATH entries that `bun run` adds, a `node` that is Bun and this
 * checkout's binaries, which a consumer's OpenCode never has.
 */
const BUN_RUN_PATH = /\/bun-node-[^/]+$|\/node_modules\/\.bin$/

/**
 * A HOME and XDG directories of its own and only the system variables, so
 * OpenCode reads no config, provider key or `OPENCODE_*` setting of the
 * machine, with `PWD` set because OpenCode takes its directory from it and a
 * spawn's `cwd` leaves it pointing at this checkout.
 */
function isolatedEnv(input: RunPlace) {
  const {dir, home, tarball} = input
  const system = ['TMPDIR', 'LANG', 'TERM'].flatMap(name => {
    const value = process.env[name]
    return value === undefined ? [] : [[name, value]]
  })
  return {
    ...Object.fromEntries(system),
    PATH: [
      join(dir, 'bin'),
      ...(process.env.PATH ?? '')
        .split(':')
        .filter(entry => !BUN_RUN_PATH.test(entry)),
    ].join(':'),
    PWD: dir,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: sharedCache(tarball),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    MOCK_API_KEY: 'x',
  }
}

/**
 * `--standalone` starts a private server under this environment, because
 * without it the CLI connects to the machine's background service, which
 * loaded its plugins from another directory and another HOME, and OpenCode 2
 * has no `--dir`, so the working directory is the project.
 */
export async function run(
  place: RunPlace,
  model = 'mock-model',
  agent?: string
) {
  const proc = Bun.spawn(
    [
      'opencode',
      'run',
      '--standalone',
      '--model',
      `mock/${model}`,
      ...(agent === undefined ? [] : ['--agent', agent]),
      'install deps',
    ],
    {
      cwd: place.dir,
      env: isolatedEnv(place),
      stdout: 'pipe',
      stderr: 'pipe',
    }
  )
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return stdout + stderr
}

/** What one run left behind for a test to read. */
export interface Ran {
  dir: string
  work: string
  output: string
  toolResults: string
  evaluated: {action: string; resources: string[]}[]
}

async function evaluatedChecks(dir: string) {
  const file = Bun.file(join(dir, 'evaluated.jsonl'))
  if (!(await file.exists())) return []
  const lines = (await file.text()).trim().split('\n')
  return lines.map(line => JSON.parse(line) as Ran['evaluated'][number])
}

async function textOf(path: string) {
  const file = Bun.file(path)
  return (await file.exists()) ? file.text() : ''
}

/**
 * One `opencode run` of the packed plugin, in which the mock stands in for the
 * LLM and asks for the one tool call that `mockEnv` names, and `prepare` adds
 * files to the consumer before the run.
 */
export interface Session {
  tarball: string
  mockEnv: (dir: string, work: string) => Record<string, string>
  check: (ran: Ran) => Promise<void>
  setup: Setup & {prepare?: (dir: string) => Promise<void>}
}

/**
 * Runs one `Session` in a new consumer beside a running mock.
 *
 * @see tooling/README.md, section `opencode-plugin/fixtures/consumer.ts`
 */
export async function session(input: Session) {
  const {tarball, mockEnv, check, setup} = input
  const work = mkdtempSync(join(tmpdir(), 'operator-oc-work-'))
  const dir = mkdtempSync(join(tmpdir(), 'operator-oc-e2e-'))
  const mock = Bun.spawn(
    [
      'bun',
      'run',
      join(repo, 'tooling/opencode-plugin/fixtures/mock-provider.ts'),
    ],
    {
      cwd: work,
      env: {...process.env, ...mockEnv(dir, work)},
      stdout: 'ignore',
      stderr: 'ignore',
    }
  )

  const home = mkdtempSync(join(tmpdir(), 'operator-oc-home-'))
  try {
    const port = await waitForPort(join(work, 'mock.port'))
    await consumer(dir, tarball, port, setup)
    await setup.prepare?.(dir)
    const output = await run({dir, home, tarball}, setup.model, setup.agent)
    await check({
      dir,
      work,
      output,
      toolResults: await textOf(join(work, 'tool-results.jsonl')),
      evaluated: await evaluatedChecks(dir),
    })
  } finally {
    mock.kill()
    for (const path of [work, home, dir, `${dir}-alias`])
      rmSync(path, {recursive: true, force: true})
  }
}

/** Writes `files` into the consumer and commits all of it, as a git repo. */
export async function committed(dir: string, files: Record<string, string>) {
  await Promise.all(
    Object.entries(files).map(async ([path, text]) =>
      Bun.write(join(dir, path), text)
    )
  )
  const git = Bun.spawn(
    [
      'bash',
      '-ec',
      'git init -q -b main && git add -A && git -c user.email=test@example.com -c user.name=Test commit -q -m init',
    ],
    {cwd: dir, stdout: 'ignore', stderr: 'pipe'}
  )
  if ((await git.exited) !== 0)
    throw new Error(await new Response(git.stderr).text())
}
