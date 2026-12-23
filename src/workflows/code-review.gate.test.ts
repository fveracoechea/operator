import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {layerWith} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

/** A clone whose gate passes only once the ignored `installed` file exists. */
const cloned = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["test -f installed"]}}' > .github/agent-review.json`,
  "printf 'installed\\n' > .gitignore",
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
])

const review = Effect.fn('CodeReviewGateTest.review')(function* (cwd: string) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: CodeReview, input: {target: {_tag: 'WorkingTree'}}})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd)
    )
})

describe('CodeReview, a gate command that fails', () => {
  test('writes no Step Record, so a rerun on the same tree runs the gate again', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        yield* GitTest.shell({
          cwd,
          script: "printf 'export const a = 2\\n' > a.ts",
        })
        const first = yield* review(cwd)
        yield* GitTest.shell({cwd, script: 'touch installed'})
        const second = yield* review(cwd)
        expect(first.result).toMatchObject({
          _tag: 'Stopped',
          reason: {_tag: 'GateFailed', command: 'test -f installed'},
        })
        expect(second.result._tag).toBe('AwaitingApproval')
      }),
    })
  })
})

describe('CodeReview, a working tree with no change', () => {
  test('stops before the gate and any model call', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls, posted: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        const run = yield* review(cwd)
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {_tag: 'NoChanges', base: 'origin/main'},
        })
        expect(calls).toEqual([])
      }),
    })
  })
})
