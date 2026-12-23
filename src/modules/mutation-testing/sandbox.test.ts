import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'
import {Minimatch} from 'minimatch'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Sandbox} from './sandbox.ts'

/** A temporary project holding `files`, with `script` run in it after. */
const project = Effect.fn('SandboxTest.project')(function* (
  files: Readonly<Record<string, string>>,
  script = 'true'
) {
  const root = yield* Files.tempFolder
  yield* Effect.forEach(
    Object.entries(files),
    ([path, text]) => Files.writeText({path: `${root}/${path}`, text}),
    {discard: true, concurrency: 'unbounded'}
  )
  const done = yield* Subprocess.run({cmd: ['sh', '-ec', script], cwd: root})
  expect(done.stderr).toBe('')
  return root
})

const sortedIgnores = Effect.fn('SandboxTest.sortedIgnores')(function* (
  root: string
) {
  const ignores = yield* Sandbox.ignores(root)
  return ignores.toSorted()
})

/** Matched as Stryker's project reader matches an ignore pattern. */
function matches(glob: string, path: string) {
  return new Minimatch(glob, {dot: true, flipNegate: true, nocase: true}).match(
    path
  )
}

describe('Sandbox.ignores', () => {
  test('a pipe is ignored, and a regular file beside it is not', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* project(
          {'.env.local': 'A=1', 'src/a.ts': ''},
          'mkfifo .env.secrets.local src/pipe'
        )
        const found = yield* sortedIgnores(root)
        expect(found).toEqual(['/.env.secrets.local', '/src/pipe'])
      }),
    }))

  test('a link to a folder or to nothing is ignored, and a link to a file is not', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* project(
          {'skills/a/SKILL.md': '', 'a.ts': ''},
          'ln -s skills/a to-folder; ln -s a.ts to-file.ts; ln -s gone.ts to-nothing.ts'
        )
        const found = yield* sortedIgnores(root)
        expect(found).toEqual(['/to-folder', '/to-nothing.ts'])
      }),
    }))

  test('a nested linked worktree is ignored whole', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* project(
          {
            '.git/worktrees/agent/commondir': '../..\n',
            '.claude/worktrees/agent/a.ts': '',
          },
          'echo "gitdir: $PWD/.git/worktrees/agent" > .claude/worktrees/agent/.git; mkfifo .claude/worktrees/agent/pipe'
        )
        const found = yield* Sandbox.ignores(root)
        expect(found).toEqual(['/.claude/worktrees/agent/'])
      }),
    }))

  test('a linked worktree with a relative gitdir is ignored too', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* project({
          '.git/worktrees/agent/commondir': '../..\n',
          'trees/agent/.git': 'gitdir: ../../.git/worktrees/agent\n',
        })
        const found = yield* Sandbox.ignores(root)
        expect(found).toEqual(['/trees/agent/'])
      }),
    }))

  test('a submodule is kept, also one in a folder named worktrees', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const root = yield* project({
          '.git/modules/worktrees/lib/HEAD': '',
          'worktrees/lib/.git': 'gitdir: ../../.git/modules/worktrees/lib\n',
          'worktrees/lib/a.ts': '',
        })
        const found = yield* Sandbox.ignores(root)
        expect(found).toEqual([])
      }),
    }))

  test('folders Stryker always skips are not walked', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const folders = [
          'node_modules',
          '.git',
          '.next',
          '.nuxt',
          '.svelte-kit',
        ]
        const root = yield* project(
          Object.fromEntries(folders.map(folder => [`${folder}/a/x.ts`, ''])),
          folders.map(folder => `mkfifo ${folder}/a/pipe`).join('; ')
        )
        const found = yield* Sandbox.ignores(root)
        expect(found).toEqual([])
      }),
    }))

  test('a path with glob characters matches only itself', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const paths = ['a[b]/pipe', 'ab/pipe', '{a,b}/pipe', 'a/pipe']
        const root = yield* project(
          Object.fromEntries(
            paths.map(path => [path.replace('pipe', 'x.ts'), ''])
          ),
          paths.map(path => `mkfifo '${path}'`).join('; ')
        )
        const patterns = yield* Sandbox.ignores(root)
        expect(
          paths.map(
            path => patterns.filter(glob => matches(glob, `/${path}`)).length
          )
        ).toEqual([1, 1, 1, 1])
      }),
    }))
})
