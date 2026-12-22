import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from './main.ts'

const {layer} = Git

const {shell} = GitTest

/** A repo with one commit holding `a.ts` and `src/b.ts`. */
const committed = Effect.fn('GitFilesTest.committed')(function* () {
  const cwd = yield* GitTest.repo([
    'mkdir -p src/deep',
    "printf 'one\\n' > a.ts",
    "printf 'two\\n' > src/b.ts",
    "printf 'three\\n' > src/deep/c.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  const head = yield* shell({cwd, script: 'git rev-parse HEAD'})
  return {cwd, head: Sha.make(head)}
})

describe('Git.show', () => {
  test('gives the text of a file at a commit, or none for a path the commit lacks', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head} = yield* committed()
        const git = yield* Git
        const found = yield* git.show({cwd, commit: head, path: 'src/b.ts'})
        const missing = yield* git.show({cwd, commit: head, path: 'nope.ts'})
        expect(found).toEqual(Option.some('two\n'))
        expect(missing).toEqual(Option.none())
      }),
    }))
})

describe('Git.listFiles', () => {
  test('lists the files under each path at a commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head} = yield* committed()
        const git = yield* Git
        const files = yield* git.listFiles({cwd, commit: head, paths: ['src']})
        const all = yield* git.listFiles({cwd, commit: head, paths: ['.']})
        expect(files).toEqual(['src/b.ts', 'src/deep/c.ts'])
        expect(all).toEqual(['a.ts', 'src/b.ts', 'src/deep/c.ts'])
      }),
    }))
})

describe('Git.commitPaths', () => {
  test('commits only the named paths of the checkout on top of the parent', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head} = yield* committed()
        yield* shell({
          cwd,
          script:
            "printf 'ONE\\n' > a.ts; printf 'TWO\\n' > src/b.ts; printf 'new\\n' > d.ts",
        })
        const git = yield* Git
        const commit = yield* git.commitPaths({
          cwd,
          parent: head,
          paths: ['a.ts'],
        })
        const parent = yield* shell({cwd, script: `git rev-parse ${commit}^`})
        expect(parent).toBe(head)
        const a = yield* git.show({cwd, commit, path: 'a.ts'})
        const b = yield* git.show({cwd, commit, path: 'src/b.ts'})
        const d = yield* git.show({cwd, commit, path: 'd.ts'})
        expect(a).toEqual(Option.some('ONE\n'))
        expect(b).toEqual(Option.some('two\n'))
        expect(d).toEqual(Option.none())
      }),
    }))
})

describe('Git.diffNames and Git.diff', () => {
  test('name the files that differ between two commits and give the patch', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head} = yield* committed()
        yield* shell({cwd, script: "printf 'two\\nmore\\n' > src/b.ts"})
        const git = yield* Git
        const commit = yield* git.commitPaths({
          cwd,
          parent: head,
          paths: ['src/b.ts'],
        })
        const names = yield* git.diffNames({cwd, from: head, to: commit})
        const patch = yield* git.diff({cwd, from: head, to: commit})
        expect(names).toEqual(['src/b.ts'])
        expect(patch).toContain('--- a/src/b.ts\n+++ b/src/b.ts\n')
        expect(patch).toEndWith(' two\n+more\n')
      }),
    }))
})

describe('Git.grepMatches', () => {
  test('gives every occurrence of each fixed string under the paths at a commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir -p src',
          "printf '// @public @public\\n// @beta\\n' > src/a.ts",
          "printf '// @beta\\n' > b.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const rev = yield* shell({cwd, script: 'git rev-parse HEAD'})
        const git = yield* Git
        const matches = yield* git.grepMatches({
          cwd,
          commit: Sha.make(rev),
          fixed: ['@public', '@beta', '@alias'],
          paths: ['src'],
        })
        expect(matches).toEqual([
          {path: 'src/a.ts', match: '@public'},
          {path: 'src/a.ts', match: '@public'},
          {path: 'src/a.ts', match: '@beta'},
        ])
      }),
    }))
})
