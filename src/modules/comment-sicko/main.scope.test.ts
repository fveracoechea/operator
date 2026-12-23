import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {Git, Sha} from '../git/main.ts'
import {Snapshot} from '../review-target/main.ts'
import {CommentSicko, Scope} from './main.ts'

const layer = CommentSicko.layerNoDeps.pipe(
  Layer.provideMerge(Git.layer),
  Layer.provide(Layer.mock(AgentHost, {}))
)

const range = {start: 1, end: 2}

describe('CommentSicko.scope', () => {
  test('a diff keeps the added lines of its source files, outside the folders given as vendored', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        const head = Sha.make('a'.repeat(40))
        const snapshot = Snapshot.cases.WorkingTree.make({
          head,
          base: head,
          baseBranch: 'main',
          files: [
            {path: 'src/a.ts', ranges: [range]},
            {path: 'src/a.gen.ts', ranges: [range]},
            {path: 'README.md', ranges: [range]},
            {path: 'repos/effect/x.ts', ranges: [range]},
            {path: 'src/repos/y.tsx', ranges: [range]},
            {path: 'src/z.css', ranges: [range]},
          ],
        })
        const scope = yield* sicko.scope({
          cwd: '/repo',
          snapshot,
          vendored: ['repos'],
        })
        expect(scope).toEqual(
          Scope.cases.Diff.make({
            files: [
              {path: 'src/a.ts', ranges: [range]},
              {path: 'src/repos/y.tsx', ranges: [range]},
              {path: 'src/z.css', ranges: [range]},
            ],
          })
        )
      }),
    }))

  test('a project that gives no vendored folder has its own repos folder cleaned', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        const head = Sha.make('a'.repeat(40))
        const files = [
          {path: 'src/a.ts', ranges: [range]},
          {path: 'repos/billing/x.ts', ranges: [range]},
        ]
        const snapshot = Snapshot.cases.WorkingTree.make({
          head,
          base: head,
          baseBranch: 'main',
          files,
        })
        const scope = yield* sicko.scope({cwd: '/repo', snapshot})
        expect(scope).toEqual(Scope.cases.Diff.make({files}))
      }),
    }))

  test('a sweep lists every source file under its paths at the snapshot, outside the folders given as vendored', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir -p src repos/effect',
          "printf '// a\\n' > src/a.ts",
          "printf '// gen\\n' > src/b.gen.ts",
          "printf 'notes\\n' > src/notes.md",
          "printf '// vendored\\n' > repos/effect/v.ts",
          "printf '// root\\n' > c.mjs",
          'git add -A',
          'git commit -q -m init',
        ])
        const rev = yield* GitTest.shell({cwd, script: 'git rev-parse HEAD'})
        const head = Sha.make(rev)
        const sicko = yield* CommentSicko
        const scope = yield* sicko.scope({
          cwd,
          snapshot: Snapshot.cases.Paths.make({head, base: head, paths: ['.']}),
          vendored: ['repos/'],
        })
        expect(scope).toEqual(
          Scope.cases.Sweep.make({paths: ['c.mjs', 'src/a.ts']})
        )
      }),
    }))

  test('says how many source files it leaves out as vendored', async () => {
    const logged: unknown[] = []
    const logger = Logger.make(({message}) => logged.push(message))
    await EffectTest.runLive({
      layer: Layer.merge(layer, Logger.layer([logger])),
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        const head = Sha.make('a'.repeat(40))
        const snapshot = Snapshot.cases.WorkingTree.make({
          head,
          base: head,
          baseBranch: 'main',
          files: [
            {path: 'src/a.ts', ranges: [range]},
            {path: 'repos/mine/x.ts', ranges: [range]},
            {path: 'repos/mine/notes.md', ranges: [range]},
          ],
        })
        yield* sicko.scope({cwd: '/repo', snapshot, vendored: ['repos/']})
        expect(logged.flat()).toEqual([
          'Comment Sicko leaves out 1 source file under the folders that vendored lists in .github/agent-review.json.',
        ])
      }),
    })
  })
})

describe('CommentSicko.batches', () => {
  test('a sweep splits into batches of ten files, and a diff stays one batch', () => {
    const paths = Array.from({length: 23}, (_, index) => `f${index}.ts`)
    const batches = CommentSicko.batches(Scope.cases.Sweep.make({paths}))
    const diff = Scope.cases.Diff.make({
      files: paths.map(path => ({path, ranges: [range]})),
    })
    expect(batches.map(batch => batch._tag === 'Sweep' && batch.paths)).toEqual(
      [paths.slice(0, 10), paths.slice(10, 20), paths.slice(20)]
    )
    expect(CommentSicko.batches(diff)).toEqual([diff])
  })

  test('an empty scope has no batch, so no session starts', () => {
    expect(CommentSicko.batches(Scope.cases.Sweep.make({paths: []}))).toEqual(
      []
    )
    expect(CommentSicko.batches(Scope.cases.Diff.make({files: []}))).toEqual([])
  })
})
