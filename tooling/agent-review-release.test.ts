import {afterAll, describe, expect, test} from 'bun:test'
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

import {manifest, sh, temp} from './agent-review-jobs-fixture.ts'
import {repoRoot} from './skill-tree.ts'

const INSTALL = join(
  repoRoot,
  '.github/actions/agent-review-operator/install.sh'
)

/** The name JSR's npm registry gives @fveracoechea/operator. */
const JSR_NAME = '@jsr/fveracoechea__operator'

/** A tarball as JSR's npm registry serves it: JSR's package.json, no bin. */
function jsrTarball(version: string, holds = version) {
  const dir = temp('operator-jsr-tarball-')
  mkdirSync(join(dir, 'package/src'), {recursive: true})
  writeFileSync(
    join(dir, 'package/package.json'),
    JSON.stringify({name: JSR_NAME, version: holds, type: 'module'})
  )
  writeFileSync(join(dir, 'package/src/bin.ts'), `console.log('${holds}')\n`)
  sh(dir, 'tar -czf operator.tgz package')
  const tarball = readFileSync(join(dir, 'operator.tgz'))
  const integrity = `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`
  return {version, tarball, integrity}
}

interface Jsr {
  readonly url: string
  readonly requests: string[]
}

/**
 * JSR's npm registry for @fveracoechea/operator, which lists 1.2.3 and 1.2.4,
 * 1.2.6 with a wrong integrity, and 1.2.7 whose package.json holds 9.9.9.
 */
function jsr(): Jsr {
  const releases = [
    jsrTarball('1.2.3'),
    jsrTarball('1.2.4'),
    {...jsrTarball('1.2.6'), integrity: 'sha512-AAAA'},
    jsrTarball('1.2.7', '9.9.9'),
  ]
  const requests: string[] = []
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    fetch(request): Response {
      const {pathname} = new URL(request.url)
      requests.push(`${request.headers.get('authorization') ?? ''} ${pathname}`)
      const served = releases.find(
        ({version}) => pathname === `/tarballs/${version}.tgz`
      )
      if (served !== undefined) return new Response(served.tarball)
      if (pathname !== '/@jsr%2ffveracoechea__operator')
        return new Response('', {status: 404})
      const base = `http://localhost:${server.port}/tarballs`
      return Response.json({
        name: JSR_NAME,
        'dist-tags': {latest: '1.2.4'},
        versions: Object.fromEntries(
          releases.map(({version, integrity}) => [
            version,
            {
              name: JSR_NAME,
              version,
              dist: {tarball: `${base}/${version}.tgz`, integrity},
            },
          ])
        ),
      })
    },
  })
  afterAll(() => server.stop(true))
  return {url: `http://localhost:${server.port}`, requests}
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
  return {exitCode, stdout: stdout + stderr, outputs, dest}
}

/** The package the install left at `root`, or undefined. */
function installedAt(root: string | undefined): unknown {
  if (root === undefined) return undefined
  const path = join(root, 'package.json')
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}

const ROOT = 'node_modules/@fveracoechea/operator'

describe('every agent review job installs operator from JSR', () => {
  const served = jsr()

  test("with no version, the action's own release installs, with no token", async () => {
    const run = await install({OPERATOR_JSR_REGISTRY: served.url})
    expect(run.exitCode).toBe(0)
    expect(run.outputs).toEqual({
      root: join(run.dest, ROOT),
      version: '1.2.3',
    })
    expect(installedAt(run.outputs.root)).toMatchObject({
      name: JSR_NAME,
      version: '1.2.3',
    })
    expect(existsSync(join(run.outputs.root ?? '', 'src/bin.ts'))).toBe(true)
    expect(served.requests.every(line => line.startsWith(' '))).toBe(true)
  })

  test('the publish job installs the version the plan job recorded, not the action’s own', async () => {
    const run = await install({
      OPERATOR_JSR_REGISTRY: served.url,
      ACTION_ROOT: actionRoot('1.2.3'),
      VERSION: '1.2.4',
    })
    expect(run.exitCode).toBe(0)
    expect(run.outputs.version).toBe('1.2.4')
    expect(installedAt(run.outputs.root)).toMatchObject({version: '1.2.4'})
  })

  test('a version JSR does not list is refused and installs nothing', async () => {
    const run = await install({
      OPERATOR_JSR_REGISTRY: served.url,
      VERSION: '1.2.5',
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::Could not install @fveracoechea/operator@1.2.5 from JSR.'
    )
    expect(existsSync(run.dest)).toBe(false)
    expect(run.outputs).toEqual({})
  })

  test('a tarball whose integrity does not match is refused', async () => {
    const run = await install({
      OPERATOR_JSR_REGISTRY: served.url,
      VERSION: '1.2.6',
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain('Integrity check failed')
    expect(existsSync(run.dest)).toBe(false)
  })

  test('a package that holds another version is refused', async () => {
    const run = await install({
      OPERATOR_JSR_REGISTRY: served.url,
      VERSION: '1.2.7',
    })
    expect(run.exitCode).toBe(1)
    expect(run.stdout).toContain(
      '::error::The operator release 1.2.7 holds version 9.9.9.'
    )
    expect(existsSync(run.dest)).toBe(false)
  })

  test.each(['main', '1.2', 'v1.2.3', '1.2.3; touch pwned', '../1.2.3', ''])(
    '%p is not a release version, and is refused before any request',
    async version => {
      const before = served.requests.length
      const run = await install({
        OPERATOR_JSR_REGISTRY: served.url,
        VERSION: version,
        ACTION_ROOT: actionRoot('main'),
      })
      expect(run.exitCode).toBe(1)
      expect(run.stdout).toContain('is not an operator release version.')
      expect(served.requests.length).toBe(before)
    }
  )
})
