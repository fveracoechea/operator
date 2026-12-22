import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {Git} from '../git/main.ts'
import {CommentSicko} from './main.ts'

const layer = CommentSicko.layerNoDeps.pipe(
  Layer.provideMerge(Git.layer),
  Layer.provide(Layer.mock(AgentHost, {}))
)

/**
 * A checkout with uncommitted comments, its snapshot, and a cleanup commit on
 * the snapshot that the checkout does not hold yet.
 */
const cleaned = Effect.fn('CommentSickoDeliverTest.cleaned')(function* () {
  const cwd = yield* GitTest.repo([
    "printf 'const a = 1\\n' > a.ts",
    "printf 'const b = 1\\n' > b.ts",
    'git add -A',
    'git commit -q -m init',
    "printf '// a\\nconst a = 1\\n' > a.ts",
    "printf '// b\\nconst b = 1\\n' > b.ts",
  ])
  const git = yield* Git
  const {commit: head} = yield* git.snapshot({cwd})
  yield* GitTest.shell({
    cwd,
    script: "printf 'const a = 1\\n' > a.ts; printf 'const b = 1\\n' > b.ts",
  })
  const applied = yield* git.commitPaths({
    cwd,
    parent: head,
    paths: ['a.ts', 'b.ts'],
  })
  yield* GitTest.shell({
    cwd,
    script: `git show ${head}:a.ts > a.ts; git show ${head}:b.ts > b.ts`,
  })
  return {cwd, head, applied}
})

const read = 'cat a.ts b.ts'

describe('CommentSicko.deliver', () => {
  test('puts the cleanup on each file that still matches the snapshot', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied} = yield* cleaned()
        const sicko = yield* CommentSicko
        const written = yield* sicko.deliver({cwd, head, applied})
        const text = yield* GitTest.shell({cwd, script: read})
        expect(written).toEqual(['a.ts', 'b.ts'])
        expect(text).toBe('const a = 1\nconst b = 1')
      }),
    }))

  test('refuses to write any file when one changed since the snapshot', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied} = yield* cleaned()
        yield* GitTest.shell({cwd, script: "printf '// b2\\n' >> b.ts"})
        const sicko = yield* CommentSicko
        const error = yield* sicko
          .deliver({cwd, head, applied})
          .pipe(Effect.flip)
        const text = yield* GitTest.shell({cwd, script: read})
        expect(error).toMatchObject({
          _tag: 'CommentSicko.FilesChanged',
          files: ['b.ts'],
        })
        expect(text).toBe('// a\nconst a = 1\n// b\nconst b = 1\n// b2')
      }),
    }))

  test('a second delivery finds the cleanup in place and writes nothing', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd, head, applied} = yield* cleaned()
        const sicko = yield* CommentSicko
        yield* sicko.deliver({cwd, head, applied})
        const again = yield* sicko.deliver({cwd, head, applied})
        expect(again).toEqual([])
      }),
    }))
})
