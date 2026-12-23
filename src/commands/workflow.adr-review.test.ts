import type {Script} from '../fixtures/adr-review.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {
  ADDS_THREE,
  BLOCKER,
  NOTE,
  project,
  reviewLayer,
} from '../fixtures/adr-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

function layerWith(script: Script) {
  return Layer.mergeAll(
    reviewLayer({script, calls: []}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(Review, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Oxlint, {}),
    BunServices.layer
  )
}

interface OperatorInput {
  readonly cwd: string
  readonly argv: readonly string[]
}

/** `operator workflow <argv>` run in `cwd`. */
const operator = Effect.fn('AdrReviewCommandTest.operator')(function* (
  input: OperatorInput
) {
  const {cwd, argv} = input
  yield* Command.runWith(
    workflow({
      commentCleanup: CommentCleanup,
      codeReview: CodeReview,
      ruleChanges: workflowRuleChanges(RuleChanges),
      adrReview: adrReview(AdrReview),
    }),
    {version: 'test'}
  )([...argv, '--model-source', 'api-key']).pipe(
    Effect.provideService(Workflow.Directory, cwd),
    Effect.provideService(Logger.LogToStderr, true)
  )
})

describe('operator workflow adr-review', () => {
  test('reviews the working tree, and prints the outcome, the report and the run folder', async () =>
    EffectTest.run({
      layer: layerWith({
        report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [NOTE]}]},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        yield* operator({
          cwd,
          argv: ['adr-review', '--base', 'main', '--run-id', 'r1'],
        })
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([
          'adr-review: pass, 1 note on 1 file.',
          `Report: ${cwd}/.operator/runs/r1/adr-review.md`,
          `Run folder: ${cwd}/.operator/runs/r1`,
        ])
      }),
    }))

  test('fails the Command when a finding blocks', async () =>
    EffectTest.run({
      layer: layerWith({
        report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]},
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const error = yield* operator({
          cwd,
          argv: ['adr-review', '--base', 'main'],
        }).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'UserError',
          userMessage:
            'adr-review: fail, 1 blocking finding and 0 notes on 1 file.',
        })
      }),
    }))

  test('fails the Command when the review did not complete', async () =>
    EffectTest.run({
      layer: layerWith({incomplete: 'no-report'}),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const error = yield* operator({
          cwd,
          argv: ['adr-review', '--base', 'main'],
        }).pipe(Effect.flip)
        expect(error).toMatchObject({_tag: 'UserError'})
      }),
    }))

  test('ends a CI review job cleanly where the poster job takes over', async () =>
    EffectTest.run({
      layer: layerWith({report: {adrs: []}}),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const input = `{"target": {"_tag": "WorkingTree", "base": "main"}, "publish": {"number": 42, "head": "${'a'.repeat(40)}"}}`
        yield* operator({
          cwd,
          argv: [
            'adr-review',
            '--profile',
            'ci',
            '--input',
            input,
            '--run-id',
            'r1',
            '--steps',
            'diff,numbering,judge',
            '--hand-off',
          ],
        })
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([
          `Ran the selected Steps of adr-review. publish has no Step Record yet, so a later job runs it.\nRun folder: ${cwd}/.operator/runs/r1`,
        ])
      }),
    }))

  test('takes no --base with --pr', async () =>
    EffectTest.run({
      layer: layerWith({report: {adrs: []}}),
      effect: Effect.gen(function* () {
        const error = yield* operator({
          cwd: '/tmp',
          argv: ['adr-review', '--pr', '7', '--base', 'main'],
        }).pipe(Effect.flip)
        expect(
          'errors' in error ? error.errors.map(({message}) => message) : []
        ).toEqual([
          "--pr reviews against the pull request's own base, so it takes no --base.",
        ])
      }),
    }))
})
