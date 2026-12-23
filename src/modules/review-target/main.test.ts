import {describe, expect, test} from 'bun:test'
import {Effect, Exit, Scope} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {ReviewTarget, Target} from './main.ts'

const {layer} = ReviewTarget

const {shell} = GitTest

/**
 * A clone on a `feature` branch with `a.ts` committed, after `origin/main`
 * changed the last line of `a.ts`, and with `ignored.log` in its `.gitignore`.
 */
const forked = Effect.fn('ReviewTargetTest.forked')(function* () {
  const cwd = yield* GitTest.clone([
    "printf 'ignored.log\\n' > .gitignore",
    "printf 'one\\ntwo\\nthree\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* shell({
    cwd: `${cwd}/../origin`,
    script: "printf 'one\\ntwo\\nTHREE\\n' > a.ts; git commit -q -am later",
  })
  yield* shell({cwd, script: 'git fetch -q; git switch -q -c feature'})
  return cwd
})

const workingTree = Target.cases.WorkingTree.make({})

describe('ReviewTarget.snapshot of a WorkingTree', () => {
  test('includes uncommitted and untracked files and leaves out ignored ones', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        yield* shell({
          cwd,
          script: [
            "printf 'one\\nTWO\\nthree\\n' > a.ts",
            "printf 'staged\\n' > s.ts",
            'git add s.ts',
            "printf 'untracked\\n' > b.ts",
            "printf 'noise\\n' > ignored.log",
          ].join('\n'),
        })
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        const files = yield* shell({
          cwd,
          script: `git ls-tree -r --name-only ${snapshot.head}`,
        })
        const a = yield* shell({cwd, script: `git show ${snapshot.head}:a.ts`})
        expect(files.split('\n')).toEqual([
          '.gitignore',
          'a.ts',
          'b.ts',
          's.ts',
        ])
        expect(a).toBe('one\nTWO\nthree')
      }),
    }))

  test("diffs against the merge-base with origin's default branch", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const fork = yield* shell({cwd, script: 'git rev-parse HEAD'})
        yield* shell({
          cwd,
          script: [
            "printf 'd\\n' > d.ts",
            'git add d.ts',
            'git commit -q -m d',
            "printf 'one\\nTWO\\nthree\\n' > a.ts",
          ].join('\n'),
        })
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        expect(snapshot).toMatchObject({
          _tag: 'WorkingTree',
          base: fork,
          baseBranch: 'origin/main',
          files: [
            {path: 'a.ts', ranges: [{start: 2, end: 2}]},
            {path: 'd.ts', ranges: [{start: 1, end: 1}]},
          ],
        })
      }),
    }))

  test('diffs against the branch that base names', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        yield* shell({
          cwd,
          script: [
            "printf 'p\\n' > p.ts",
            'git add p.ts',
            'git commit -q -m parent',
            'git switch -q -c child',
            "printf 'q\\n' > q.ts",
          ].join('\n'),
        })
        const parent = yield* shell({cwd, script: 'git rev-parse feature'})
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd,
          target: Target.cases.WorkingTree.make({base: 'feature'}),
        })
        expect(snapshot).toMatchObject({
          base: parent,
          baseBranch: 'feature',
          files: [{path: 'q.ts', ranges: [{start: 1, end: 1}]}],
        })
      }),
    }))

  test('fails on a base that names no commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const targets = yield* ReviewTarget
        const error = yield* targets
          .snapshot({
            cwd,
            target: Target.cases.WorkingTree.make({base: 'nope'}),
          })
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'ReviewTarget.BaseNotFound',
          base: 'nope',
        })
        expect(error.message).toContain('nope')
      }),
    }))

  test('fails with no base and no origin HEAD to default to', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(['git commit -q --allow-empty -m one'])
        const targets = yield* ReviewTarget
        const error = yield* targets
          .snapshot({cwd, target: workingTree})
          .pipe(Effect.flip)
        expect(error._tag).toBe('ReviewTarget.NoDefaultBase')
        expect(error.message).toContain('--base')
      }),
    }))

  test('fails on a base that shares no history with the working tree', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'git commit -q --allow-empty -m one',
          'git switch -q --orphan other',
          'git commit -q --allow-empty -m two',
        ])
        const targets = yield* ReviewTarget
        const error = yield* targets
          .snapshot({
            cwd,
            target: Target.cases.WorkingTree.make({base: 'main'}),
          })
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'ReviewTarget.NoMergeBase',
          base: 'main',
        })
      }),
    }))
})

describe('ReviewTarget.snapshot of Paths', () => {
  test('snapshots the working tree, keeps the paths, and bases on HEAD', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const head = yield* shell({cwd, script: 'git rev-parse HEAD'})
        yield* shell({cwd, script: "printf 'edited\\n' > a.ts"})
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd,
          target: Target.cases.Paths.make({paths: ['a.ts', 'src']}),
        })
        const a = yield* shell({cwd, script: `git show ${snapshot.head}:a.ts`})
        expect(snapshot).toMatchObject({
          _tag: 'Paths',
          base: head,
          paths: ['a.ts', 'src'],
        })
        expect(a).toBe('edited')
      }),
    }))

  test('names each path from the root of the repo, when given from a subfolder or absolute', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const root = yield* forked()
        yield* shell({cwd: root, script: 'mkdir -p src && echo b > src/b.ts'})
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({
          cwd: `${root}/src`,
          target: Target.cases.Paths.make({
            paths: ['b.ts', '../a.ts', `${root}/src/b.ts`, '.', '..'],
          }),
        })
        expect(snapshot).toMatchObject({
          _tag: 'Paths',
          paths: ['src/b.ts', 'a.ts', 'src/b.ts', 'src', '.'],
        })
      }),
    }))
})

const worktreeCount = Effect.fn('ReviewTargetTest.worktreeCount')(function* (
  cwd: string
) {
  const list = yield* shell({cwd, script: 'git worktree list --porcelain'})
  return list.split('\n').filter(line => line.startsWith('worktree ')).length
})

describe('ReviewTarget.worktrees', () => {
  test('opens the head and the base detached, and removes both when the scope closes', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        yield* shell({cwd, script: "printf 'edited\\n' > a.ts"})
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        const scope = yield* Scope.make()
        const worktrees = yield* targets
          .worktrees({cwd, snapshot})
          .pipe(Scope.provide(scope))
        const head = yield* shell({
          cwd: worktrees.head.path,
          script: 'cat a.ts',
        })
        const base = yield* shell({
          cwd: worktrees.base.path,
          script: 'cat a.ts',
        })
        const open = yield* worktreeCount(cwd)
        yield* Scope.close(scope, Exit.void)
        const closed = yield* worktreeCount(cwd)
        const left = yield* Effect.forEach(
          [worktrees.head.path, worktrees.base.path],
          path => Files.exists(path),
          {concurrency: 1}
        )
        expect(worktrees.head.commit).toBe(snapshot.head)
        expect(worktrees.base.commit).toBe(snapshot.base)
        expect([head, base]).toEqual(['edited', 'one\ntwo\nthree'])
        expect([open, closed]).toEqual([3, 1])
        expect(left).toEqual([false, false])
      }),
    }))

  test('removes both worktrees when the scope closes on a failure', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        const opened: string[] = []
        const error = yield* Effect.gen(function* () {
          const worktrees = yield* targets.worktrees({cwd, snapshot})
          opened.push(worktrees.head.path, worktrees.base.path)
          return yield* Effect.fail('Step failed')
        }).pipe(Effect.scoped, Effect.flip)
        const count = yield* worktreeCount(cwd)
        const left = yield* Effect.forEach(opened, path => Files.exists(path), {
          concurrency: 1,
        })
        expect(error).toBe('Step failed')
        expect(count).toBe(1)
        expect(left).toEqual([false, false])
      }),
    }))
})

describe('ReviewTarget.checkTree', () => {
  test('passes on an untouched worktree, and on one with a new untracked file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        const {head} = yield* targets.worktrees({cwd, snapshot})
        yield* targets.checkTree(head)
        yield* shell({cwd: head.path, script: 'echo notes > notes.md'})
        yield* targets.checkTree(head)
      }),
    }))

  test('fails with the tracked files that changed', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const targets = yield* ReviewTarget
        const snapshot = yield* targets.snapshot({cwd, target: workingTree})
        const {head} = yield* targets.worktrees({cwd, snapshot})
        yield* shell({cwd: head.path, script: "printf 'agent\\n' > a.ts"})
        const error = yield* targets.checkTree(head).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'ReviewTarget.TreeChanged',
          worktree: head.path,
          files: ['a.ts'],
        })
        expect(error.message).toContain('a.ts')
      }),
    }))
})
