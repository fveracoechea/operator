import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {serve} from '../fixtures/oxlint-releases.ts'
import {
  PAGES,
  REPORTS,
  layerAnswering,
  reviewedProject,
} from '../fixtures/rule-changes.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Adr} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

const host = AgentHost.layerTest({})

const layer = Layer.mergeAll(
  Layer.mock(Adr, {}),
  Review.layerNoDeps.pipe(
    Layer.provideMerge(CommentSicko.layerNoDeps),
    Layer.provide([
      host,
      ReviewTarget.layer,
      Layer.mock(GitHub, {}),
      MutationTesting.layerTest({}),
    ])
  ),
  ReviewTarget.layer,
  BunServices.layer
).pipe(Layer.provideMerge(layerAnswering(tag => REPORTS[tag])))

interface OperatorInput {
  readonly url: string
  readonly argv: readonly string[]
}

/** `operator workflow <argv>` against the releases at `url`, and its stdout. */
const operator = Effect.fn('WorkflowRuleChangesTest.operator')(function* (
  input: OperatorInput
) {
  const command = Command.runWith(
    workflow({
      commentCleanup: CommentCleanup,
      codeReview: CodeReview,
      ruleChanges: workflowRuleChanges(RuleChanges),
      adrReview: adrReview(AdrReview),
    }),
    {version: 'test'}
  )([...input.argv, '--model-source', 'api-key'])
  yield* command.pipe(
    Effect.provideService(Oxlint.ReleasesUrl, input.url),
    Effect.provideService(Logger.LogToStderr, true)
  )
  return yield* TestConsole.logLines
})

describe('operator workflow rule-changes', () => {
  test('reads the project --project names, and prints the counts and the run folder', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.95.0')
        const served = yield* serve({pages: PAGES})
        const [summary, folder] = yield* operator({
          url: served.url,
          argv: ['rule-changes', '--project', cwd],
        })
        expect(summary).toBe(
          'rule-changes read 2 oxlint releases after the reviewed 1.95.0 and up to the installed 1.97.0: 1 added, 0 updated, 1 fixed, 0 deprecated rules, and dropped 1 entry whose commit is not in the notes; the report is in rule-changes.md.'
        )
        expect(folder).toStartWith(`Run folder: ${cwd}/.operator/runs/`)
        const report = yield* Files.readText(
          `${String(folder).replace('Run folder: ', '')}/rule-changes.md`
        )
        expect(report._tag).toBe('Some')
      }),
    }))

  test('says when no release lies in the range', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* reviewedProject('1.97.0')
        const served = yield* serve({pages: PAGES})
        const [summary] = yield* operator({
          url: served.url,
          argv: ['rule-changes', '--project', cwd],
        })
        expect(summary).toBe(
          'rule-changes found no oxlint release after the reviewed 1.97.0 and up to the installed 1.97.0; the report is in rule-changes.md.'
        )
      }),
    }))
})
