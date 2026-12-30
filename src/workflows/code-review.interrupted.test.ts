import {expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {layerWith} from '../fixtures/code-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

const repo = GitTest.clone([
  'mkdir -p .github',
  `printf '%s' '{"gate": {"commands": ["touch installed"]}, "mutation-testing": true, "mutation-install": "touch installed"}' > .github/agent-review.json`,
  "printf 'export const a = 1\\n' > a.ts",
  'git add -A',
  'git commit -q -m init',
  'git switch -q -c feature',
  "printf 'export const B = () => null\\n' > b.tsx",
  'git add -A',
  'git commit -q -m feature',
  'git update-ref refs/pull/7/head HEAD',
  'git switch -q main',
])

for (const how of ['new run', '--continue'] as const)
  test(`shard has its install after an interrupted run: ${how}`, async () => {
    const seen: boolean[] = []
    const testing = Layer.mock(MutationTesting, {
      run: ({root}) =>
        Effect.gen(function* () {
          const installed = yield* Files.exists(`${root}/installed`)
          seen.push(installed)
          if (seen.length === 1) return yield* Effect.die(new Error('killed'))
          return {
            dealt: 0,
            survivors: [],
            untested: [],
            notTested: [],
            failures: [],
            detected: 0,
            timings: {},
            breakAt: 100,
            selection: 'focused',
          }
        }),
      readTimings: () => Effect.succeed({}),
      writeTimings: () => Effect.void,
    })
    await EffectTest.runLive({
      layer: layerWith({calls: [], posted: [], testing}),
      effect: Effect.gen(function* () {
        const cwd = yield* repo
        const workflow = yield* Workflow
        const start = workflow.run({
          definition: CodeReview,
          input: {target: {_tag: 'PullRequest', number: 7}},
        })
        yield* Effect.gen(function* () {
          const {runId} = yield* start.pipe(Effect.map(Workflow.finished))
          yield* how === 'new run'
            ? start
            : workflow.continueRun({definition: CodeReview, runId})
        }).pipe(
          Effect.provideService(Workflow.Directory, cwd),
          Effect.provideService(DomainSpecificAgents.Profile, 'local')
        )
        expect(seen).toEqual([true, true])
      }),
    })
  })
