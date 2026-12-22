import type {Judged} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {Git, Sha} from '../git/main.ts'
import {CommentSicko, Scope} from './main.ts'

const layer = CommentSicko.layerNoDeps.pipe(
  Layer.provideMerge(Git.layer),
  Layer.provide(Layer.mock(AgentHost, {}))
)

const A = [
  'export const a = 1',
  '// noise',
  'export const b = 2 // trailing',
  '/**',
  ' * Restates b.',
  ' */',
  'export function total() {}',
  '',
].join('\n')

const B = "export const s = '/* x */'\n"

/** A committed repo holding `a.ts` and `b.ts`, opened as its own worktree. */
const checkout = Effect.fn('CommentSickoSuggestTest.checkout')(function* () {
  const cwd = yield* GitTest.repo([])
  yield* Files.writeText({path: `${cwd}/a.ts`, text: A})
  yield* Files.writeText({path: `${cwd}/b.ts`, text: B})
  yield* GitTest.shell({cwd, script: 'git add -A; git commit -q -m init'})
  const head = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
  return {path: cwd, commit: Sha.make(head)}
})

const WHOLE = Scope.cases.Diff.make({
  files: [
    {path: 'a.ts', ranges: [{start: 1, end: 7}]},
    {path: 'b.ts', ranges: [{start: 1, end: 1}]},
  ],
})

const suggestAll = Effect.fn('CommentSickoSuggestTest.suggestAll')(function* (
  judged: Judged
) {
  const worktree = yield* checkout()
  const sicko = yield* CommentSicko
  return yield* sicko.suggest({worktree, scope: WHOLE, judged})
})

describe('CommentSicko.suggest', () => {
  test('suggests each verified deletion as the head lines it removes and what is left of them', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const suggested = yield* suggestAll({
          deletions: [
            {path: 'a.ts', text: '// noise'},
            {path: 'a.ts', text: '// trailing'},
            {path: 'a.ts', text: '/**\n * Restates b.\n */'},
          ],
          keeps: [],
          flags: [],
        })
        expect(suggested).toEqual({
          suggestions: [
            {
              path: 'a.ts',
              text: '// noise',
              start: 2,
              end: 2,
              lines: ['// noise'],
              replacement: [],
            },
            {
              path: 'a.ts',
              text: '// trailing',
              start: 3,
              end: 3,
              lines: ['export const b = 2 // trailing'],
              replacement: ['export const b = 2'],
            },
            {
              path: 'a.ts',
              text: '/**\n * Restates b.\n */',
              start: 4,
              end: 6,
              lines: ['/**', ' * Restates b.', ' */'],
              replacement: [],
            },
          ],
          flags: [],
          skipped: 0,
          outOfScope: 0,
        })
      }),
    }))

  test('drops and counts a deletion Apply skips, and every deletion in a file that fails the comments-only check', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const suggested = yield* suggestAll({
          deletions: [
            {path: 'a.ts', text: '// noise'},
            {path: 'a.ts', text: '// not in the file'},
            {path: 'b.ts', text: '/* x */'},
          ],
          keeps: [],
          flags: [],
        })
        expect(suggested.suggestions.map(({text}) => text)).toEqual([
          '// noise',
        ])
        expect(suggested.skipped).toBe(2)
      }),
    }))

  test("anchors a Reshape Flag on its symbol's line, else on its comment's, and counts one with neither on a reviewed line", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const rename = {
          path: 'a.ts',
          symbol: 'total',
          comment: '/**\n * Restates b.\n */',
          kind: 'rename',
          reason: 'Say what it totals.',
        } as const
        const unnamed = {...rename, symbol: 'elsewhere'}
        const suggested = yield* suggestAll({
          deletions: [],
          keeps: [],
          flags: [rename, unnamed, {...unnamed, comment: '// gone'}],
        })
        expect(suggested.flags).toEqual([
          {flag: rename, line: 7, code: 'export function total() {}'},
          {flag: unnamed, line: 4, code: '/**'},
        ])
        expect(suggested.outOfScope).toBe(1)
      }),
    }))
})

describe('CommentSicko.gone', () => {
  test('a comment is gone at a commit once its file no longer holds its exact text', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {path: cwd, commit: before} = yield* checkout()
        yield* Files.writeText({
          path: `${cwd}/a.ts`,
          text: A.replace('// noise', '// noise and more'),
        })
        yield* GitTest.shell({
          cwd,
          script: 'git rm -q b.ts; git commit -q -am edit',
        })
        const edited = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
        const after = Sha.make(edited)
        const sicko = yield* CommentSicko
        const noise = {cwd, path: 'a.ts', text: '// noise'}
        const there = yield* sicko.gone({...noise, commit: before})
        const extended = yield* sicko.gone({...noise, commit: after})
        const untouched = yield* sicko.gone({
          ...noise,
          commit: after,
          text: '// trailing',
        })
        const deleted = yield* sicko.gone({
          cwd,
          commit: after,
          path: 'b.ts',
          text: '/* x */',
        })
        expect(there).toBe(false)
        expect(extended).toBe(true)
        expect(untouched).toBe(false)
        expect(deleted).toBe(true)
      }),
    }))
})

describe('CommentSicko.suggest, on what the report cannot back', () => {
  test('a Reshape Flag whose comment the file does not hold is not anchored, though a reviewed line names its symbol', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const suggested = yield* suggestAll({
          deletions: [],
          keeps: [],
          flags: [
            {
              path: 'a.ts',
              symbol: 'total',
              comment: '// not in the file',
              kind: 'rename',
              reason: 'Say what it totals.',
            },
          ],
        })
        expect(suggested.flags).toEqual([])
        expect(suggested.outOfScope).toBe(1)
      }),
    }))

  test('two deletions on one line make one suggestion that removes both', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([])
        yield* Files.writeText({
          path: `${cwd}/c.ts`,
          text: 'export const c = 1 /* one */ // two\nexport const d = 2\n',
        })
        yield* GitTest.shell({cwd, script: 'git add -A; git commit -q -m init'})
        const head = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
        const sicko = yield* CommentSicko
        const suggested = yield* sicko.suggest({
          worktree: {path: cwd, commit: Sha.make(head)},
          scope: Scope.cases.Diff.make({
            files: [{path: 'c.ts', ranges: [{start: 1, end: 2}]}],
          }),
          judged: {
            deletions: [
              {path: 'c.ts', text: '/* one */'},
              {path: 'c.ts', text: '// two'},
            ],
            keeps: [],
            flags: [],
          },
        })
        expect(suggested.suggestions).toEqual([
          {
            path: 'c.ts',
            text: '/* one */',
            start: 1,
            end: 1,
            lines: ['export const c = 1 /* one */ // two'],
            replacement: ['export const c = 1'],
          },
        ])
      }),
    }))
})

describe('CommentSicko.gone, on the lines a change adds', () => {
  test('a comment gone from those lines is gone, though the same text stays elsewhere in the file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {path: cwd, commit} = yield* checkout()
        const sicko = yield* CommentSicko
        const noise = {cwd, commit, path: 'a.ts', text: '// noise'}
        const elsewhere = yield* sicko.gone({
          ...noise,
          ranges: [{start: 3, end: 7}],
        })
        const onThem = yield* sicko.gone({
          ...noise,
          ranges: [{start: 1, end: 2}],
        })
        expect(elsewhere).toBe(true)
        expect(onThem).toBe(false)
      }),
    }))
})
