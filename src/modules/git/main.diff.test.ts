import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from './main.ts'

const {layer} = Git

const {shell} = GitTest

/** A clone whose `origin/main` moved on after `feature` branched from it. */
const forked = Effect.fn('GitDiffTest.forked')(function* () {
  const cwd = yield* GitTest.clone([
    "printf 'one\\ntwo\\nthree\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* shell({
    cwd: `${cwd}/../origin`,
    script: "printf 'later\\n' > c.ts; git add -A; git commit -q -m later",
  })
  yield* shell({cwd, script: 'git fetch -q; git switch -q -c feature'})
  return cwd
})

describe('Git.resolve', () => {
  test('gives the commit a revision names, or none for an unknown one', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(['git commit -q --allow-empty -m one'])
        const git = yield* Git
        const head = yield* git.resolve({cwd, rev: 'HEAD'})
        const missing = yield* git.resolve({cwd, rev: 'no-such-branch'})
        const expected = yield* shell({cwd, script: 'git rev-parse HEAD'})
        expect(head).toEqual(Option.some(Sha.make(expected)))
        expect(missing).toEqual(Option.none())
      }),
    }))
})

describe('Git.defaultBranch', () => {
  test("is the origin remote's HEAD branch", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone(['git commit -q --allow-empty -m one'])
        const git = yield* Git
        const branch = yield* git.defaultBranch({cwd})
        expect(branch).toEqual(Option.some('origin/main'))
      }),
    }))

  test('is none without an origin HEAD', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo(['git commit -q --allow-empty -m one'])
        const git = yield* Git
        const branch = yield* git.defaultBranch({cwd})
        expect(branch).toEqual(Option.none())
      }),
    }))
})

describe('Git.mergeBase', () => {
  test('is the commit a branch forked from, not the base branch tip', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* forked()
        const git = yield* Git
        const facts = yield* shell({
          cwd,
          script: 'git rev-parse HEAD origin/main',
        })
        const [fork = '', tip = ''] = facts.split('\n')
        const base = yield* git.mergeBase({
          cwd,
          head: Sha.make(fork),
          base: Sha.make(tip),
        })
        expect(base).toEqual(Option.some(Sha.make(fork)))
      }),
    }))

  test('is none for unrelated histories', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'git commit -q --allow-empty -m one',
          'git switch -q --orphan other',
          'git commit -q --allow-empty -m two',
        ])
        const facts = yield* shell({cwd, script: 'git rev-parse main other'})
        const [main = '', other = ''] = facts.split('\n')
        const git = yield* Git
        const base = yield* git.mergeBase({
          cwd,
          head: Sha.make(main),
          base: Sha.make(other),
        })
        expect(base).toEqual(Option.none())
      }),
    }))
})

describe('Git.addedRanges', () => {
  test('gives the added and changed lines of each file in the head numbering', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '1\\n2\\n3\\n4\\n5\\n6\\n' > a.ts",
          "printf 'gone\\n' > gone.ts",
          "printf 'keep\\ndrop\\n' > shrink.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        yield* shell({
          cwd,
          script: [
            "printf 'new\\n1\\n2\\nTHREE\\n4\\n5\\n6\\n7\\n' > a.ts",
            'rm gone.ts',
            "printf 'keep\\n' > shrink.ts",
            "printf 'x\\ny\\n' > 'b c.ts'",
            "printf 'q\\n' > 'quo\"te.ts'",
            "printf 'u\\n' > 'ünï.ts'",
            'git add -A',
            'git commit -q -m change',
          ].join('\n'),
        })
        const revs = yield* shell({cwd, script: 'git rev-parse HEAD^ HEAD'})
        const [from = '', to = ''] = revs.split('\n')
        const git = yield* Git
        const files = yield* git.addedRanges({
          cwd,
          from: Sha.make(from),
          to: Sha.make(to),
        })
        expect(files).toEqual([
          {
            path: 'a.ts',
            ranges: [
              {start: 1, end: 1},
              {start: 4, end: 4},
              {start: 8, end: 8},
            ],
          },
          {path: 'b c.ts', ranges: [{start: 1, end: 2}]},
          {path: 'quo"te.ts', ranges: [{start: 1, end: 1}]},
          {path: 'ünï.ts', ranges: [{start: 1, end: 1}]},
        ])
      }),
    }))
})
