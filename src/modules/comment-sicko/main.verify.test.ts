import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {Git, Sha} from '../git/main.ts'
import {CommentSicko} from './main.ts'

const layer = CommentSicko.layerNoDeps.pipe(
  Layer.provideMerge(Git.layer),
  Layer.provide(Layer.mock(AgentHost, {}))
)

const PATHS = ['a.ts', 's.css', 't.ts', 'n.ts']

interface EditedInput {
  readonly script: string
  readonly paths: readonly string[]
}

/** A commit of commented files, then the commit an edit of `paths` makes on it. */
const edited = Effect.fn('CommentSickoVerifyTest.edited')(function* (
  input: EditedInput
) {
  const {script, paths} = input
  const cwd = yield* GitTest.repo([
    "printf '// noise\\n// oxlint-disable-next-line no-console -- cli\\nconsole.log(1)\\n' > a.ts",
    "printf '/* noise */\\n.a { color: red }\\n' > s.css",
    "printf '// noise\\nexport type T = 1\\n' > t.ts",
    'printf \'/* v8 ignore next */\\nexport const load = () => import(/* webpackChunkName: "x" */ "./x")\\n/** @deprecated Use load. */\\nexport const old = load\\n\' > p.ts',
    'git add -A',
    'git commit -q -m init',
  ])
  const rev = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
  const head = Sha.make(rev)
  yield* GitTest.shell({cwd, script})
  const git = yield* Git
  const applied = yield* git.commitPaths({cwd, parent: head, paths})
  const sicko = yield* CommentSicko
  const before = yield* sicko.count({cwd, commit: head, paths: PATHS})
  return {cwd, head, applied, before}
})

describe('CommentSicko.verify', () => {
  test('passes a comments-only change, counts after it, and leaves a type-only file to a person', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied, before} = yield* edited({
          script: [
            "printf '// oxlint-disable-next-line no-console -- cli\\nconsole.log(1)\\n' > a.ts",
            "printf '.a { color: red }\\n' > s.css",
            "printf 'export type T = 1\\n' > t.ts",
          ].join('\n'),
          paths: ['a.ts', 's.css', 't.ts'],
        })
        const sicko = yield* CommentSicko
        const verified = yield* sicko.verify({
          cwd,
          head,
          applied,
          before,
          paths: PATHS,
        })
        expect(verified).toEqual({
          after: {
            files: [{path: 'a.ts', comments: 1}],
            total: 1,
            directives: [{directive: 'oxlint-disable', count: 1}],
          },
          checked: ['a.ts', 's.css'],
          byHand: ['t.ts'],
        })
      }),
    }))

  test('fails on a code change, an added file and a file that no longer parses', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied, before} = yield* edited({
          script: [
            "printf '// noise\\n// oxlint-disable-next-line no-console -- cli\\nconsole.log(2)\\n' > a.ts",
            "printf '.a { color: red }}}\\n' > s.css",
            "printf 'export const n = 1\\n' > n.ts",
          ].join('\n'),
          paths: PATHS.filter(path => path !== 't.ts'),
        })
        const sicko = yield* CommentSicko
        const error = yield* sicko
          .verify({cwd, head, applied, before, paths: PATHS})
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'CommentSicko.NotCommentsOnly',
          files: [
            {path: 'a.ts', reason: 'code-changed'},
            {path: 'n.ts', reason: 'added'},
            {path: 's.css', reason: 'unparsable'},
          ],
          directives: [],
        })
      }),
    }))

  test('fails when a directive is gone, which minifying cannot see', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied, before} = yield* edited({
          script: "printf '// noise\\nconsole.log(1)\\n' > a.ts",
          paths: ['a.ts'],
        })
        const sicko = yield* CommentSicko
        const error = yield* sicko
          .verify({cwd, head, applied, before, paths: PATHS})
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'CommentSicko.NotCommentsOnly',
          files: [],
          directives: [{directive: 'oxlint-disable', before: 1, after: 0}],
        })
      }),
    }))

  test('fails when a coverage ignore, a bundler annotation or `@deprecated` is gone', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied} = yield* edited({
          script:
            'printf \'export const load = () => import("./x")\\nexport const old = load\\n\' > p.ts',
          paths: ['p.ts'],
        })
        const sicko = yield* CommentSicko
        const before = yield* sicko.count({cwd, commit: head, paths: ['p.ts']})
        const error = yield* sicko
          .verify({cwd, head, applied, before, paths: ['p.ts']})
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'CommentSicko.NotCommentsOnly',
          files: [],
          directives: [
            {directive: 'v8 ignore', before: 1, after: 0},
            {directive: '@deprecated', before: 1, after: 0},
            {directive: 'webpackChunkName', before: 1, after: 0},
          ],
        })
      }),
    }))
})
