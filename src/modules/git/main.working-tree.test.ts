import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from './main.ts'

const {layer} = Git

const {shell} = GitTest

const head = Effect.fn('GitWorkingTreeTest.head')(function* (cwd: string) {
  const sha = yield* shell({cwd, script: 'git rev-parse HEAD'})
  return Sha.make(sha)
})

describe('Git.changedRanges', () => {
  test('gives the lines the working tree adds or changes since a commit, committed or not', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '1\\n2\\n3\\n' > a.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const from = yield* head(cwd)
        yield* shell({
          cwd,
          script: [
            "printf '1\\n2\\nTHREE\\n' > a.ts",
            'git commit -q -am three',
            "printf 'new\\n1\\n2\\nTHREE\\n' > a.ts",
            "printf 'staged\\n' > b.ts",
            'git add b.ts',
          ].join('\n'),
        })
        const git = yield* Git
        const found = yield* git.changedRanges({cwd, from})
        expect(found).toEqual([
          {
            path: 'a.ts',
            ranges: [
              {start: 1, end: 1},
              {start: 4, end: 4},
            ],
          },
          {path: 'b.ts', ranges: [{start: 1, end: 1}]},
        ])
      }),
    }))

  test('reads an added line that starts with ++ as a line, not a file header', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf 'a\\nb\\nc\\nd\\ne\\nf\\ng\\nh\\n' > 'a b.ts'",
          'git add -A',
          'git commit -q -m init',
          'git config diff.noprefix true',
        ])
        const from = yield* head(cwd)
        yield* shell({
          cwd,
          script: "printf 'a\\n++ n\\nc\\nd\\ne\\nf\\ng\\nH\\n' > 'a b.ts'",
        })
        const git = yield* Git
        const found = yield* git.changedRanges({cwd, from})
        expect(found).toEqual([
          {
            path: 'a b.ts',
            ranges: [
              {start: 2, end: 2},
              {start: 8, end: 8},
            ],
          },
        ])
      }),
    }))

  test('names paths from the folder it runs in, and leaves out the rest', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir app',
          "printf '1\\n' > app/a.ts",
          "printf '1\\n' > top.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const from = yield* head(cwd)
        yield* shell({
          cwd,
          script: "printf '2\\n' > app/a.ts; printf '2\\n' > top.ts",
        })
        const git = yield* Git
        const ranges = yield* git.changedRanges({cwd: `${cwd}/app`, from})
        expect(ranges.map(file => file.path)).toEqual(['a.ts'])
        const names = yield* git.changedNames({cwd: `${cwd}/app`, from})
        expect(names).toEqual(['a.ts'])
      }),
    }))
})

describe('Git.addedRanges', () => {
  test('reads an added line that starts with ++ as a line, not a file header', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf 'a\\nb\\nc\\nd\\ne\\nf\\ng\\nh\\n' > a.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const from = yield* head(cwd)
        yield* shell({
          cwd,
          script: [
            "printf 'a\\n++ n\\nc\\nd\\ne\\nf\\ng\\nH\\n' > a.ts",
            'git commit -q -am change',
          ].join('\n'),
        })
        const git = yield* Git
        const to = yield* head(cwd)
        const found = yield* git.addedRanges({cwd, from, to})
        expect(found).toEqual([
          {
            path: 'a.ts',
            ranges: [
              {start: 2, end: 2},
              {start: 8, end: 8},
            ],
          },
        ])
      }),
    }))
})

describe('Git.changedNames', () => {
  test('names each file the working tree changes since a commit, a deleted one too', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '1\\n' > a.ts",
          "printf '1\\n' > gone.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const from = yield* head(cwd)
        yield* shell({
          cwd,
          script: "printf '2\\n' > a.ts; rm gone.ts; printf 'x\\n' > new.ts",
        })
        const git = yield* Git
        const found = yield* git.changedNames({cwd, from})
        expect(found).toEqual(['a.ts', 'gone.ts'])
      }),
    }))
})

describe('Git.untracked', () => {
  test('names the files git does not track and does not ignore', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf 'ignored.ts\\n' > .gitignore",
          'git add -A',
          'git commit -q -m init',
          "printf 'x\\n' > 'ü new.ts'",
          "printf 'x\\n' > ignored.ts",
        ])
        const git = yield* Git
        const found = yield* git.untracked({cwd})
        expect(found).toEqual(['ü new.ts'])
      }),
    }))
})

describe('Git.isAncestor', () => {
  test('is true for a commit HEAD descends from, and false after a force push', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '1\\n' > a.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const first = yield* head(cwd)
        yield* shell({cwd, script: "printf '2\\n' > a.ts; git commit -qam two"})
        const second = yield* head(cwd)
        yield* shell({
          cwd,
          script:
            "git reset -q --hard HEAD^; printf '3\\n' > a.ts; git commit -qam three",
        })
        const third = yield* head(cwd)
        const git = yield* Git
        const kept = yield* git.isAncestor({cwd, ancestor: first, head: third})
        const dropped = yield* git.isAncestor({
          cwd,
          ancestor: second,
          head: third,
        })
        expect([kept, dropped]).toEqual([true, false])
      }),
    }))
})

describe('Git.mergeTree', () => {
  test('gives the tree of a clean merge, and none for a conflict', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '1\\n' > a.ts",
          'git add -A',
          'git commit -q -m init',
          'git switch -q -c other',
          "printf 'other\\n' > b.ts",
          "printf 'theirs\\n' > a.ts",
          'git add -A',
          'git commit -q -m other',
          'git switch -q main',
          "printf 'more\\n' > c.ts",
          "printf 'ours\\n' > a.ts",
          'git add -A',
          'git commit -q -m more',
        ])
        const ours = yield* head(cwd)
        const other = yield* shell({cwd, script: 'git rev-parse other'})
        const theirs = Sha.make(other)
        const git = yield* Git
        const found = yield* git.mergeTree({cwd, ours, theirs})
        expect(found).toEqual(Option.none())
        yield* shell({
          cwd,
          script: "printf 'theirs\\n' > a.ts; git commit -qam same",
        })
        const same = yield* head(cwd)
        const clean = yield* git.mergeTree({cwd, ours: same, theirs})
        expect(Option.isSome(clean)).toBe(true)
        const files = yield* shell({
          cwd,
          script: `git ls-tree --name-only ${Option.getOrElse(clean, () => '')}`,
        })
        expect(files.split('\n')).toEqual(['a.ts', 'b.ts', 'c.ts'])
      }),
    }))
})
