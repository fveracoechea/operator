import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {PostReviewInput} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger, Option, Schema} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {layerWith, pulled} from '../fixtures/code-review.ts'
import {TestTerminal} from '../fixtures/test-terminal.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {Adr} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {Decision, FindingId} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

interface Recorded {
  readonly calls: RunInput<ReportSchema>[]
  readonly posted: PostReviewInput[]
}

/** The code-review services on pull request 7, plus Comment Sicko's. */
function layerFor(seen: Recorded) {
  return Layer.mergeAll(
    Layer.mock(Adr, {}),
    layerWith(seen),
    Layer.mock(CommentSicko, {}),
    Layer.mock(Oxlint, {}),
    Layer.mock(AgentHost, {})
  )
}

interface OperatorInput {
  readonly cwd: string
  readonly argv: readonly string[]
}

/** `operator workflow <argv>` run in `cwd`. */
const operator = Effect.fn('PullRequestCommandTest.operator')(function* (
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

/** The validation messages `operator workflow <argv>` fails with. */
const failure = Effect.fn('PullRequestCommandTest.failure')(function* (
  input: OperatorInput
) {
  const error = yield* operator(input).pipe(Effect.flip)
  return 'errors' in error
    ? error.errors.map(({message}) => message).join('\n')
    : String(error)
})

const encodeDecision = Schema.encodeEffect(Schema.fromJsonString(Decision))

function recorded(): Recorded {
  return {calls: [], posted: []}
}

describe('operator workflow code-review --pr', () => {
  test('stops awaiting approval, and prints how to approve and post', async () => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* operator({
          cwd,
          argv: ['code-review', '--pr', '7', '--run-id', 'r1'],
        })
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([
          'code-review found 1 blocker and 1 nice to have from 5 of 5 Reviewers, so the draft requests changes.',
          `Draft: ${cwd}/.operator/runs/r1/review.md`,
          'Approve and post: operator workflow code-review --continue r1',
          `Run folder: ${cwd}/.operator/runs/r1`,
        ])
        expect(seen.posted).toEqual([])
      }),
    })
  })

  test('--post posts at once with the event --event names, and prints where', async () => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* operator({
          cwd,
          argv: [
            'code-review',
            '--pr',
            '7',
            '--post',
            '--event',
            'COMMENT',
            '--run-id',
            'r2',
          ],
        })
        const lines = yield* TestConsole.logLines
        expect(lines).toEqual([
          'code-review posted a review that only comments, with 2 inline comments: https://github.com/o/r/pull/7#pullrequestreview-1',
          `Run folder: ${cwd}/.operator/runs/r2`,
        ])
        expect(seen.posted[0]?.review.event).toBe('COMMENT')
      }),
    })
  })

  test('--continue with --approval posts the decision it gives', async () => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* operator({
          cwd,
          argv: ['code-review', '--pr', '7', '--run-id', 'r3'],
        })
        const result = yield* Files.readText(
          `${cwd}/.operator/runs/r3/result.json`
        )
        const nice =
          /"fingerprint": "([0-9a-f]{12})"[^}]*"tier": "nice-to-have"/su.exec(
            Option.getOrElse(result, () => '')
          )?.[1]
        const approval = yield* encodeDecision({
          keep: nice === undefined ? [] : [FindingId.make(nice)],
        })
        yield* operator({
          cwd,
          argv: ['code-review', '--continue', 'r3', '--approval', approval],
        })
        expect(seen.posted[0]?.review.event).toBe('APPROVE')
        expect(seen.posted[0]?.review.comments.map(({path}) => path)).toEqual([
          'b.tsx',
        ])
      }),
    })
  })

  test('--continue with no --approval asks in the terminal, and posts what the developer keeps', async () => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        yield* operator({
          cwd,
          argv: ['code-review', '--pr', '7', '--run-id', 'r4'],
        })
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('down')
        yield* TestTerminal.inputKey('enter')
        yield* TestTerminal.inputKey('enter')
        yield* operator({cwd, argv: ['code-review', '--continue', 'r4']})
        expect(seen.posted).toHaveLength(1)
        expect(seen.posted[0]?.review.event).toBe('REQUEST_CHANGES')
        expect(seen.posted[0]?.review.comments.map(({path}) => path)).toEqual([
          'a.ts',
        ])
      }),
    })
  })
})

describe('operator workflow code-review flag checks', () => {
  test.each([
    [['--post'], '--post posts to a pull request, so it needs --pr.'],
    [['--pr', '7', '--base', 'main'], 'so it takes no --base'],
    [['--approval', '{"keep": []}'], 'so it needs --continue'],
    [
      ['--continue', 'r1', '--event', 'APPROVE'],
      '--continue runs on the stored input',
    ],
  ])('fails on %p before any Step runs', async (flags, message) => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const text = yield* failure({cwd, argv: ['code-review', ...flags]})
        const runs = yield* Files.exists(`${cwd}/.operator/runs`)
        expect(text).toContain(message)
        expect(runs).toBe(false)
        expect(seen.calls).toEqual([])
      }),
    })
  })

  test('fails on an --input that posts a working tree, before any Step runs', async () => {
    const seen = recorded()
    await EffectTest.run({
      layer: layerFor(seen),
      effect: Effect.gen(function* () {
        const cwd = yield* pulled
        const text = yield* failure({
          cwd,
          argv: [
            'code-review',
            '--input',
            '{"target": {"_tag": "WorkingTree"}, "post": true}',
          ],
        })
        const runs = yield* Files.exists(`${cwd}/.operator/runs`)
        expect(text).toContain('--post posts to a pull request')
        expect(runs).toBe(false)
      }),
    })
  })
})
