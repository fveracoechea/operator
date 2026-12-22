import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from './lib/effect-test.ts'
import {GitTest} from './lib/git-test.ts'
import {PackageRoot} from './lib/package-root.ts'
import {Subprocess} from './lib/subprocess.ts'

/** Packing and installing fetch the package's dependencies from the registry. */
const INSTALL_MS = 180_000

/**
 * A git Consumer Project with the tarball `bun pm pack` writes for this
 * checkout installed, so its `node_modules/.bin/operator` is the packed bin.
 */
const installedConsumer = Effect.fn('CliTest.installedConsumer')(function* () {
  const work = yield* GitTest.repo([])
  const version = yield* PackageRoot.version
  yield* GitTest.shell({
    cwd: PackageRoot.path,
    script: `bun pm pack --ignore-scripts --quiet --destination '${work}'`,
  })
  return yield* GitTest.repo([
    `printf '{"name":"consumer","type":"module","private":true}\\n' > package.json`,
    `bun add --dev --exact '${work}/fveracoechea-operator-${version}.tgz' --ignore-scripts`,
    "printf 'node_modules/\\n.operator/\\n' > .gitignore",
    "printf '# Consumer\\n' > README.md",
    'git add -A',
    'git commit -q -m init',
  ])
})

const EVENT = '{"tool_name":"Bash","tool_input":{"command":"npx prettier ."}}'

function bin(entry: string, args: readonly string[]) {
  return Subprocess.run({
    cmd: [process.execPath, entry, ...args],
    cwd: PackageRoot.path,
    stdin: EVENT,
  })
}

const transpiler = new Bun.Transpiler({loader: 'ts'})

/** Every source file `entry` loads through a static import, itself included. */
async function loaded(entry: string) {
  const root = Bun.pathToFileURL(`${PackageRoot.path}/`)
  const seen = new Set<string>()
  async function visit(url: URL): Promise<void> {
    if (seen.has(url.href)) return
    seen.add(url.href)
    const text = await Bun.file(url).text()
    await Promise.all(
      transpiler
        .scanImports(text.replace(/^#!.*/u, ''))
        .filter(
          ({kind, path}) => kind === 'import-statement' && path.startsWith('.')
        )
        .map(async ({path}) => visit(new URL(path, url)))
    )
  }
  await visit(new URL(entry, root))
  return [...seen].map(href => href.slice(root.href.length))
}

describe('the operator bin', () => {
  test('answers a Hook as src/cli.ts does', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const args = ['claude-hooks', 'block-prettier']
        const light = yield* bin('src/bin.ts', args)
        const whole = yield* bin('src/cli.ts', args)
        expect(light.stdout).toContain('"permissionDecision":"deny"')
        expect(light).toEqual(whole)
      }),
    }))

  test('loads no Workflow and no other Command to run a Hook', async () => {
    const files = [
      ...(await loaded('src/bin.ts')),
      ...(await loaded('src/hooks.ts')),
    ]
    expect(files).toContain('src/hooks/block-prettier.ts')
    expect(
      files.filter(
        file =>
          file === 'src/cli.ts' ||
          file.startsWith('src/workflows/') ||
          (file.startsWith('src/commands/') &&
            file !== 'src/commands/claude-hooks.ts')
      )
    ).toEqual([])
  })

  test.each([
    [['claude-hooks', 'list']],
    [['claude-hooks', 'no-such-hook']],
    [['claude-hooks', 'block-prettier', '--no-such-flag']],
    [['claude-hooks', 'block-prettier', '--help']],
    [['--version']],
  ])('serves %j from src/cli.ts', async args =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const light = yield* bin('src/bin.ts', args)
        const whole = yield* bin('src/cli.ts', args)
        expect(light).toEqual(whole)
      }),
    })
  )

  test('reports a Hook defect on stderr and leaves stdout empty', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const failed = yield* Subprocess.run({
          cmd: [
            'sh',
            '-c',
            `exec '${process.execPath}' src/bin.ts claude-hooks block-prettier < .`,
          ],
          cwd: PackageRoot.path,
        })
        expect(failed.stdout).toBe('')
        expect(failed.stderr).toContain('EISDIR')
        expect(failed.exitCode).toBe(1)
      }),
    }))

  test('reports a defect on stderr and leaves stdout empty', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const run = yield* Subprocess.run({
          cmd: [
            'sh',
            '-c',
            `exec '${process.execPath}' src/cli.ts claude-hooks block-prettier < .`,
          ],
          cwd: PackageRoot.path,
        })
        expect(run.stdout).toBe('')
        expect(run.stderr).toContain('EISDIR')
        expect(run.exitCode).toBe(1)
      }),
    }))
})

describe('the operator bin, installed from the packed tarball', () => {
  test(
    'runs operator workflow, which only src/cli.ts serves',
    async () =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const cwd = yield* installedConsumer()
          const run = yield* Subprocess.run({
            cmd: [
              `${cwd}/node_modules/.bin/operator`,
              'workflow',
              'comment-cleanup',
              '--paths',
              'README.md',
              '--deliver',
              'return',
              '--run-id',
              'packed',
            ],
            cwd,
          })
          const [summary, folder] = run.stdout.split('\n')
          expect(run.exitCode).toBe(0)
          expect(summary).toBe(
            'comment-cleanup deleted 0 comments (0 -> 0 comment lines in 0 files), skipped 0 and flagged 0 symbols; the patch is in patch.diff.'
          )
          expect(folder).toEndWith('/.operator/runs/packed')
        }),
      }),
    INSTALL_MS
  )
})
