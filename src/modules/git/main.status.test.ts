import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from './main.ts'

const {layer} = Git

const {shell} = GitTest

/**
 * A repo whose second commit adds, changes, deletes and links files under
 * `docs/adr`, and changes a file outside it.
 */
const changed = Effect.fn('GitStatusTest.changed')(function* () {
  const cwd = yield* GitTest.repo([
    'mkdir -p docs/adr',
    "printf 'one\\n' > docs/adr/0001-one.md",
    "printf 'two\\n' > docs/adr/0002-two.md",
    "printf 'a\\n' > a.ts",
    'git add -A',
    'git commit -q -m one',
  ])
  yield* shell({
    cwd,
    script: [
      "printf 'one, again\\n' > docs/adr/0001-one.md",
      'git rm -q docs/adr/0002-two.md',
      "printf 'three\\n' > docs/adr/0003-three.md",
      'ln -s ../../a.ts docs/adr/0004-link.md',
      "printf 'b\\n' > a.ts",
      'git add -A',
      'git commit -q -m two',
    ].join('\n'),
  })
  const [from = '', to = ''] = (yield* shell({
    cwd,
    script: 'git rev-parse HEAD~1 HEAD',
  })).split('\n')
  return {cwd, from: Sha.make(from), to: Sha.make(to)}
})

describe('Git.diffStatus', () => {
  test('lists each changed file under the paths with whether it was added, modified or deleted', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, from, to} = yield* changed()
        const git = yield* Git
        const changes = yield* git.diffStatus({
          cwd,
          from,
          to,
          paths: ['docs/adr'],
        })
        expect(changes).toEqual([
          {status: 'modified', path: 'docs/adr/0001-one.md'},
          {status: 'deleted', path: 'docs/adr/0002-two.md'},
          {status: 'added', path: 'docs/adr/0003-three.md'},
          {status: 'added', path: 'docs/adr/0004-link.md'},
        ])
      }),
    }))

  test('is empty when nothing under the paths changed', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, from, to} = yield* changed()
        const git = yield* Git
        const changes = yield* git.diffStatus({
          cwd,
          from,
          to,
          paths: ['docs/other'],
        })
        expect(changes).toEqual([])
      }),
    }))
})

describe('Git.diff', () => {
  test('keeps to the paths when given some', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, from, to} = yield* changed()
        const git = yield* Git
        const diff = yield* git.diff({cwd, from, to, paths: ['docs/adr']})
        expect(diff).toContain('+one, again')
        expect(diff).not.toContain('diff --git a/a.ts')
        expect(diff).not.toContain('+b')
      }),
    }))
})

describe('Git.entries', () => {
  test('lists the files under the paths at a commit, telling a link from a file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, to} = yield* changed()
        const git = yield* Git
        const entries = yield* git.entries({
          cwd,
          commit: to,
          paths: ['docs/adr'],
        })
        expect(entries).toEqual([
          {path: 'docs/adr/0001-one.md', kind: 'file'},
          {path: 'docs/adr/0003-three.md', kind: 'file'},
          {path: 'docs/adr/0004-link.md', kind: 'link'},
        ])
      }),
    }))

  test('names a linked folder as one link, and lists nothing inside it', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir -p elsewhere docs',
          "printf 'x\\n' > elsewhere/0001-x.md",
          'ln -s ../elsewhere docs/adr',
          'git add -A',
          'git commit -q -m one',
        ])
        const git = yield* Git
        const head = yield* shell({cwd, script: 'git rev-parse HEAD'})
        const entries = yield* git.entries({
          cwd,
          commit: Sha.make(head),
          paths: ['docs/adr'],
        })
        expect(entries).toEqual([{path: 'docs/adr', kind: 'link'}])
      }),
    }))
})

describe('Git.init', () => {
  test('makes a folder a repo of its own, whose tree a later hash reads', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([])
        const folder = `${cwd}/inner`
        yield* shell({cwd, script: "mkdir inner && printf 'x\\n' > inner/x.md"})
        const git = yield* Git
        yield* git.init({cwd: folder})
        const top = yield* git.topLevel({cwd: folder})
        expect(top).toEndWith('/inner')
        const tree = yield* git.treeHash({cwd: folder})
        const written = yield* shell({
          cwd: folder,
          script: 'git add --all && git write-tree',
        })
        expect(tree).toBe(Sha.make(written))
      }),
    }))

  test('fails on a folder that is already a repo, and leaves its config as it was', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(['git config core.bare false'])
        const config = `${cwd}/.git/config`
        const before = yield* Files.readText(config)
        const git = yield* Git
        const error = yield* Effect.flip(git.init({cwd}))
        expect(error).toMatchObject({_tag: 'Git.GitFailed'})
        expect(error.stderr).toContain(`${cwd}/.git`)
        const after = yield* Files.readText(config)
        expect(after).toEqual(before)
      }),
    }))

  test('fails on a folder whose .git is a file, as in a linked worktree', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'git commit -q --allow-empty -m one',
          'git worktree add -q linked',
        ])
        const git = yield* Git
        const error = yield* Effect.flip(git.init({cwd: `${cwd}/linked`}))
        expect(error).toMatchObject({_tag: 'Git.GitFailed'})
      }),
    }))

  test('inits the folder it is given when git names another repo in its environment', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const other = yield* GitTest.repo([])
        const config = `${other}/.git/config`
        const before = yield* Files.readText(config)
        const folder = `${other}/inner`
        yield* shell({cwd: other, script: 'mkdir inner'})
        const git = yield* Git
        yield* Effect.acquireUseRelease(
          Effect.sync(() => {
            Bun.env.GIT_DIR = `${other}/.git`
            Bun.env.GIT_WORK_TREE = other
          }),
          () => git.init({cwd: folder}),
          () =>
            Effect.sync(() => {
              delete Bun.env.GIT_DIR
              delete Bun.env.GIT_WORK_TREE
            })
        )
        const top = yield* git.topLevel({cwd: folder})
        expect(top).toEndWith('/inner')
        const after = yield* Files.readText(config)
        expect(after).toEqual(before)
      }),
    }))
})
