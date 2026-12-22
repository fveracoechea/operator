import {afterAll, describe, expect, test} from 'bun:test'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import {join} from 'node:path'

import {manifest, sh, temp} from './agent-review-jobs-fixture.ts'
import {repoRoot} from './skill-tree.ts'

const INSTALL = join(
  repoRoot,
  '.github/actions/agent-review-operator/install.sh'
)

/**
 * An operator remote with one release tag, v1.2.3, and a tag v1.2.4 whose tree
 * says 9.9.9.
 */
function operatorRemote() {
  const work = temp('operator-remote-')
  const bare = temp('operator-bare-')
  writeFileSync(join(work, 'package.json'), manifest('1.2.3'))
  sh(
    work,
    [
      'git init -q -b main',
      'git config user.email test@example.com',
      'git config user.name Test',
      'git add -A',
      'git commit -q -m release',
      'git tag v1.2.3',
      `printf '%s' '${manifest('9.9.9')}' > package.json`,
      'git commit -q -am other',
      'git tag v1.2.4',
      `git init -q --bare ${bare}`,
      `git push -q ${bare} main --tags`,
    ].join('\n')
  )
  return `file://${bare}`
}

/** The tree of an operator action at release `version`. */
function actionRoot(version: string) {
  const root = temp('operator-action-')
  writeFileSync(join(root, 'package.json'), manifest(version))
  return root
}

interface Run {
  exitCode: number
  stdout: string
  outputs: Record<string, string>
  dest: string
}

async function install(env: Record<string, string>): Promise<Run> {
  const dir = temp('operator-install-')
  const dest = join(dir, 'operator')
  const output = join(dir, 'output.txt')
  writeFileSync(output, '')
  const child = Bun.spawn(['bash', INSTALL], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: output,
      DEST: dest,
      ACTION_ROOT: actionRoot('1.2.3'),
      TOKEN: 'job-token',
      VERSION: '',
      ...env,
    },
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  const outputs = Object.fromEntries(
    readFileSync(output, 'utf8')
      .split('\n')
      .flatMap(line => {
        const match = /^([\w-]+)=(.*)$/.exec(line)
        return match ? [[match[1], match[2]]] : []
      })
  )
  return {
    exitCode,
    stdout: stdout + stderr,
    outputs,
    dest,
  }
}

function installed(dest: string) {
  return existsSync(dest) ? readdirSync(dest) : []
}

describe('the publish job installs operator only from a release tag', () => {
  const remote = operatorRemote()

  test('a release version installs the tree of its tag, with no git folder', async () => {
    const run = await install({
      FROM: 'tag',
      VERSION: '1.2.3',
      OPERATOR_GIT: remote,
    })
    expect(run.exitCode).toBe(0)
    expect(run.outputs).toEqual({root: run.dest, version: '1.2.3'})
    expect(
      JSON.parse(readFileSync(join(run.dest, 'package.json'), 'utf8'))
    ).toMatchObject({version: '1.2.3'})
    expect(existsSync(join(run.dest, '.git'))).toBe(false)
  })

  test('a version with no release tag is refused and installs nothing', async () => {
    const run = await install({
      FROM: 'tag',
      VERSION: '1.2.5',
      OPERATOR_GIT: remote,
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::operator 1.2.5 is not a published release: fveracoechea/operator has no tag v1.2.5.'
    )
    expect(installed(run.dest)).toEqual([])
  })

  test('a tag whose tree is another version is refused', async () => {
    const run = await install({
      FROM: 'tag',
      VERSION: '1.2.4',
      OPERATOR_GIT: remote,
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::The operator release 1.2.4 holds version 9.9.9.'
    )
  })

  test.each(['main', '1.2', 'v1.2.3', '1.2.3; touch pwned', '../1.2.3', ''])(
    '%p is not a release version, and is refused before any fetch',
    async version => {
      const run = await install({
        FROM: 'tag',
        VERSION: version,
        ACTION_ROOT: actionRoot('main'),
        OPERATOR_GIT: 'file:///nowhere',
      })
      expect(run.exitCode).toBe(1)
      expect(run.stdout).toContain('is not an operator release version.')
      expect(run.stdout).not.toContain('nowhere')
    }
  )
})

interface Registry {
  readonly url: string
  readonly auth: string[]
}

/**
 * A package registry that lists 1.2.3 with its tarball, and 1.2.4 with a wrong
 * integrity.
 */
function registry(): Registry {
  const dir = temp('operator-registry-')
  mkdirSync(join(dir, 'package'))
  writeFileSync(join(dir, 'package/package.json'), manifest('1.2.3'))
  sh(dir, 'tar -czf operator.tgz package')
  const tarball = readFileSync(join(dir, 'operator.tgz'))
  const integrity = `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`
  const auth: string[] = []
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    fetch(request): Response {
      auth.push(request.headers.get('authorization') ?? '')
      const {pathname} = new URL(request.url)
      if (pathname === '/operator.tgz') return new Response(tarball)
      if (pathname !== '/@fveracoechea%2foperator')
        return new Response('', {status: 404})
      const tarballUrl = `http://localhost:${server.port}/operator.tgz`
      return Response.json({
        versions: {
          '1.2.3': {dist: {tarball: tarballUrl, integrity}},
          '1.2.4': {dist: {tarball: tarballUrl, integrity: 'sha512-AAAA'}},
        },
      })
    },
  })
  afterAll(() => server.stop(true))
  return {url: `http://localhost:${server.port}`, auth}
}

describe('the round jobs install operator from the package registry', () => {
  const served = registry()

  test("with no version, the action's own release installs, with the job token", async () => {
    const run = await install({FROM: 'registry', OPERATOR_REGISTRY: served.url})
    expect(run.exitCode).toBe(0)
    expect(run.outputs).toEqual({root: run.dest, version: '1.2.3'})
    expect(
      JSON.parse(readFileSync(join(run.dest, 'package.json'), 'utf8'))
    ).toMatchObject({version: '1.2.3'})
    expect(served.auth).toContain('Bearer job-token')
  })

  test('a version the registry does not list is refused', async () => {
    const run = await install({
      FROM: 'registry',
      VERSION: '1.2.5',
      OPERATOR_REGISTRY: served.url,
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::@fveracoechea/operator@1.2.5 is not published.'
    )
    expect(installed(run.dest)).toEqual([])
  })

  test('a tarball whose integrity does not match is refused', async () => {
    const run = await install({
      FROM: 'registry',
      VERSION: '1.2.4',
      OPERATOR_REGISTRY: served.url,
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::The tarball of @fveracoechea/operator@1.2.4 does not match its integrity.'
    )
    expect(installed(run.dest)).toEqual([])
  })
})

/**
 * A registry whose 1.2.3 tarball ships the release.lock of a package with one
 * local dependency, and `manifest` as its package.json.
 */
function lockedRegistry(manifest: string) {
  const dir = temp('operator-locked-')
  const root = join(dir, 'package')
  mkdirSync(join(root, 'dep'), {recursive: true})
  writeFileSync(
    join(root, 'dep/package.json'),
    '{"name":"dep","version":"1.0.0"}'
  )
  writeFileSync(join(root, 'package.json'), LOCKED)
  sh(
    root,
    'bun install --ignore-scripts >/dev/null 2>&1 && mv bun.lock release.lock && rm -rf node_modules'
  )
  writeFileSync(join(root, 'package.json'), manifest)
  sh(dir, 'tar -czf operator.tgz package')
  const tarball = readFileSync(join(dir, 'operator.tgz'))
  const integrity = `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    fetch(request): Response {
      const {pathname} = new URL(request.url)
      if (pathname === '/operator.tgz') return new Response(tarball)
      const tarballUrl = `http://localhost:${server.port}/operator.tgz`
      return Response.json({
        versions: {'1.2.3': {dist: {tarball: tarballUrl, integrity}}},
      })
    },
  })
  afterAll(() => server.stop(true))
  return `http://localhost:${server.port}`
}

const LOCKED = JSON.stringify({
  name: '@fveracoechea/operator',
  version: '1.2.3',
  dependencies: {dep: 'file:./dep'},
})

describe('a package that ships its lockfile installs frozen', () => {
  test('the shipped release.lock becomes the bun.lock of the install', async () => {
    const run = await install({
      FROM: 'registry',
      OPERATOR_REGISTRY: lockedRegistry(LOCKED),
    })
    expect(run.exitCode).toBe(0)
    expect(installed(run.dest)).toContain('bun.lock')
    expect(installed(run.dest)).not.toContain('release.lock')
  })

  test('a release.lock that its package.json does not match is refused', async () => {
    const run = await install({
      FROM: 'registry',
      OPERATOR_REGISTRY: lockedRegistry(manifest('1.2.3')),
    })
    expect(run.exitCode).not.toBe(0)
    expect(run.stdout).toContain('lockfile is frozen')
    expect(installed(run.dest)).toEqual([])
  })
})
