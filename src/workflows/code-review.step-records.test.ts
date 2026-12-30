import {BunServices} from '@effect/platform-bun'
import {expect, test} from 'bun:test'
import {Effect, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

const quietHost = Layer.mock(AgentHost, {
  run: run =>
    Schema.decodeEffect(run.report)({findings: []}).pipe(Effect.orDie),
})

/** The Workflow with its Step Records on disk, where the test reads them. */
const layer = Layer.mergeAll(
  Workflow.layer,
  Review.layerNoDeps.pipe(
    Layer.provideMerge(ReviewTarget.layer),
    Layer.provideMerge(CommentSicko.layerNoDeps),
    Layer.provide([
      quietHost,
      Layer.mock(GitHub, {}),
      MutationTesting.layerTest({'src/adult.ts': {survivors: [], killed: 1}}),
    ])
  ),
  DomainSpecificAgents.layer({
    agents: [CommentSicko.agent, ...Review.agents],
  }),
  BunServices.layer
).pipe(Layer.provideMerge(Git.layer))

const SETTINGS =
  '{"gate": {"commands": ["true"]}, "mutation-testing": true, "mutation-time-limit": 5}'

/**
 * What a Step Record's key holds of the Step's declaration: a record written
 * before a change to the Workflow replays after it only while each Step keeps
 * its name, its version and the fields of its key input.
 */
const Recorded = Schema.Struct({
  parts: Schema.Struct({
    step: Schema.String,
    version: Schema.Int,
    input: Schema.Record(Schema.String, Schema.Json),
  }),
})

test('a local run records each Step under its name, version and key input', async () =>
  EffectTest.runLive({
    layer,
    effect: Effect.gen(function* () {
      const cwd = yield* GitTest.clone([
        'mkdir -p .github src',
        `printf '%s\\n' '${SETTINGS}' > .github/agent-review.json`,
        `printf '%s\\n' '{"scripts": {"test": "bun test"}}' > package.json`,
        "printf 'node_modules\\n' > .gitignore",
        "printf 'export const base = 1\\n' > src/base.ts",
        'git add -A',
        'git commit -q -m base',
      ])
      yield* GitTest.shell({
        cwd,
        script: [
          'git switch -q -c feature',
          "printf 'export const adult = (age: number) => age >= 18\\n' > src/adult.ts",
        ].join('\n'),
      })
      const workflow = yield* Workflow
      const run = yield* workflow
        .run({definition: CodeReview, input: {target: {_tag: 'WorkingTree'}}})
        .pipe(
          Effect.map(Workflow.finished),
          Effect.provideService(Workflow.Directory, cwd)
        )
      expect(run.result._tag).toBe('AwaitingApproval')

      const folder = `${cwd}/.operator/step-records`
      const names = yield* Files.glob({cwd: folder, pattern: '*.json'})
      const records = yield* Effect.forEach(
        names,
        name =>
          Files.readJson({path: `${folder}/${name}`, schema: Recorded}).pipe(
            Effect.map(Option.getOrThrow)
          ),
        {concurrency: 1}
      )
      const steps = records
        .map(
          ({parts}) =>
            `${parts.step}@${parts.version} ${Object.keys(parts.input).toSorted().join(',')}`
        )
        .toSorted()
      expect(steps).toEqual(
        [
          'snapshot@1 _tag',
          'gate@4 checks,commands,head,profile,wait',
          'plan@1 base,head,settings',
          'mutation-timings@1 head',
          ...Review.roster.map(
            ({id}) => `${id}@1 agent,baseTree,files,head,plan`
          ),
          'verify@1 base,files,head,reports',
          'mutation-shard@1 base,count,head,index,install,selection,since,timeLimit,timings',
          'mutation@1 shards',
          'conclude@1 incomplete,mutation,verified',
        ].toSorted()
      )
    }),
  }))
