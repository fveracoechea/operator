import type {Deletion} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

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

const TOOL_READ = [
  ['/* istanbul ignore next */', 'suppression'],
  ['/* v8 ignore next */', 'suppression'],
  ['/* c8 ignore next */', 'suppression'],
  ['// biome-ignore lint/suspicious/noConsole: the CLI prints', 'suppression'],
  ['/* #__PURE__ */', 'directive'],
  ['/* @__PURE__ */', 'directive'],
  ['/* #__NO_SIDE_EFFECTS__ */', 'directive'],
  ['/* @__NO_SIDE_EFFECTS__ */', 'directive'],
  ['/* @vite-ignore */', 'directive'],
  ['/* webpackChunkName: "x" */', 'directive'],
  ['/* webpackIgnore: true */', 'directive'],
  ['/* webpackMode: "lazy" */', 'directive'],
  ['/* webpackPrefetch: true */', 'directive'],
  ['/* webpackPreload: true */', 'directive'],
  ['/* webpackInclude: /a/ */', 'directive'],
  ['/* webpackExclude: /b/ */', 'directive'],
  ['/* webpackExports: ["default"] */', 'directive'],
  ['/* webpackFetchPriority: "high" */', 'directive'],
  ['/** @deprecated Use `g`. */', 'directive'],
] as const

const A = [
  'import {x} from "x"',
  '// one',
  'const a = 1 // trailing',
  '  /**',
  '   * Two.',
  '   */',
  'export function f() {}',
  '// dup',
  'const b = 2',
  '// dup',
  '',
].join('\n')

/** A committed repo holding `a.ts`, opened as its own worktree. */
const checkout = Effect.fn('CommentSickoApplyTest.checkout')(function* (
  source: string
) {
  const cwd = yield* GitTest.repo([])
  yield* Files.writeText({path: `${cwd}/a.ts`, text: source})
  yield* GitTest.shell({cwd, script: 'git add -A; git commit -q -m init'})
  const head = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
  return {path: cwd, commit: Sha.make(head)}
})

interface ApplyAllInput {
  readonly deletions: readonly Deletion[]
  readonly scope?: Scope
  readonly source?: string
}

const applyAll = Effect.fn('CommentSickoApplyTest.applyAll')(function* (
  input: ApplyAllInput
) {
  const {
    deletions,
    scope = Scope.cases.Sweep.make({paths: ['a.ts']}),
    source = A,
  } = input
  const worktree = yield* checkout(source)
  const sicko = yield* CommentSicko
  const git = yield* Git
  const applied = yield* sicko.apply({
    worktree,
    scope,
    judged: {deletions, keeps: [], flags: []},
  })
  const text = yield* git.show({
    cwd: worktree.path,
    commit: applied.commit,
    path: 'a.ts',
  })
  return {applied, text: Option.getOrThrow(text), worktree}
})

describe('CommentSicko.apply', () => {
  test('deletes whole comment lines, a trailing comment and a JSDoc block, and commits the result on the worktree commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const deletions = [
          {path: 'a.ts', text: '// one'},
          {path: 'a.ts', text: '// trailing'},
          {path: 'a.ts', text: '/**\n   * Two.\n   */'},
        ]
        const {applied, text, worktree} = yield* applyAll({deletions})
        expect(text).toBe(
          [
            'import {x} from "x"',
            'const a = 1',
            'export function f() {}',
            '// dup',
            'const b = 2',
            '// dup',
            '',
          ].join('\n')
        )
        expect(applied.deletions).toEqual(deletions)
        expect(applied.skips).toEqual([])
        const parent = yield* GitTest.shell({
          cwd: worktree.path,
          script: `git rev-parse ${applied.commit}^`,
        })
        expect(parent).toBe(worktree.commit)
      }),
    }))

  test('deletes a repeated comment only when the report names every copy', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const once = yield* applyAll({
          deletions: [{path: 'a.ts', text: '// dup'}],
        })
        const twice = yield* applyAll({
          deletions: [
            {path: 'a.ts', text: '// dup'},
            {path: 'a.ts', text: '// dup'},
          ],
        })
        expect(once.applied.skips).toEqual([
          {path: 'a.ts', text: '// dup', reason: 'unplaceable'},
        ])
        expect(once.text).toBe(A)
        expect(twice.applied.skips).toEqual([])
        expect(twice.text).not.toContain('// dup')
      }),
    }))

  test('a comment text that only starts a longer comment, or is not a comment, is unplaceable', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {applied, text} = yield* applyAll({
          deletions: [
            {path: 'a.ts', text: '// on'},
            {path: 'a.ts', text: 'const b = 2'},
          ],
        })
        expect(applied.skips.map(({reason}) => reason)).toEqual([
          'unplaceable',
          'unplaceable',
        ])
        expect(text).toBe(A)
      }),
    }))

  test('skips a comment that a bundler, a coverage tool or another linter reads, and a JSDoc that holds `@deprecated`', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const source = `${TOOL_READ.map(([text]) => text).join('\n')}\n`
        const {applied, text} = yield* applyAll({
          source,
          deletions: TOOL_READ.map(([comment]) => ({
            path: 'a.ts',
            text: comment,
          })),
        })
        expect(applied.skips).toEqual(
          TOOL_READ.map(([comment, reason]) => ({
            path: 'a.ts',
            text: comment,
            reason,
          }))
        )
        expect(applied.deletions).toEqual([])
        expect(text).toBe(source)
      }),
    }))

  test('a span from one block comment to the end of a later one, and a `/*/` that only opens a comment, are unplaceable', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const source = [
          '/* a */ interface X {} /* b */',
          'const row = <p>{/* c */} x {/* d */}</p>',
          '/*/ y */',
          'const cell = <b>{/* e */1}</b>',
          '',
        ].join('\n')
        const {applied, text} = yield* applyAll({
          source,
          deletions: [
            {path: 'a.ts', text: '/* a */ interface X {} /* b */'},
            {path: 'a.ts', text: '{/* c */} x {/* d */}'},
            {path: 'a.ts', text: '/*/'},
            {path: 'a.ts', text: '{/* e */1'},
          ],
        })
        expect(applied.skips.map(({reason}) => reason)).toEqual([
          'unplaceable',
          'unplaceable',
          'unplaceable',
          'unplaceable',
        ])
        expect(text).toBe(source)
      }),
    }))

  test('still deletes one whole block comment and one whole JSX comment', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {applied, text} = yield* applyAll({
          source: 'const n = 1 /* a */\nconst row = <p>{/* c */}x</p>\n',
          deletions: [
            {path: 'a.ts', text: '/* a */'},
            {path: 'a.ts', text: '{/* c */}'},
          ],
        })
        expect(applied.skips).toEqual([])
        expect(text).toBe('const n = 1\nconst row = <p>x</p>\n')
      }),
    }))

  test('a diff scope deletes only a comment on an added line', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {applied, text} = yield* applyAll({
          scope: Scope.cases.Diff.make({
            files: [{path: 'a.ts', ranges: [{start: 3, end: 3}]}],
          }),
          deletions: [
            {path: 'a.ts', text: '// one'},
            {path: 'a.ts', text: '// trailing'},
          ],
        })
        expect(applied.skips).toEqual([
          {path: 'a.ts', text: '// one', reason: 'out-of-scope'},
        ])
        expect(text).toContain('// one\nconst a = 1\n')
      }),
    }))
})
