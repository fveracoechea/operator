import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'

import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Deferred, Effect, Exit, Fiber, Layer, Option, Schema} from 'effect'

import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {
  AgentHost,
  HostFailed,
  StepIncomplete,
} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CodeReview} from './code-review.ts'

type Answer = 'report' | 'incomplete' | 'tamper' | 'fail' | 'hang'

/**
 * Holds every session until all five have started; a `fail` session then
 * fails before the others go on, and a `hang` session waits to be interrupted.
 */
interface Hold {
  readonly everyoneIn: Deferred.Deferred<void>
  readonly failed: Deferred.Deferred<void>
  readonly interrupted: string[]
}

interface HostInput {
  readonly calls: RunInput<ReportSchema>[]
  readonly answers?: Readonly<Record<string, Answer>>
  readonly hold?: Hold
}

function makeHold(): Hold {
  return {
    everyoneIn: Deferred.makeUnsafe(),
    failed: Deferred.makeUnsafe(),
    interrupted: [],
  }
}

interface HeldInput {
  readonly hold: Hold
  readonly calls: number
  readonly agent: string
  readonly answer: Answer
}

const held = Effect.fn('CodeReviewTest.held')(function* (input: HeldInput) {
  const {hold, calls, agent, answer} = input
  const started =
    calls === Review.roster.length
      ? Deferred.succeed(hold.everyoneIn, undefined)
      : Effect.void
  if (answer === 'hang')
    return yield* started.pipe(
      Effect.andThen(Effect.never),
      Effect.onInterrupt(() => Effect.sync(() => hold.interrupted.push(agent)))
    )
  yield* started
  if (answer !== 'fail') return yield* Deferred.await(hold.failed)
  yield* Deferred.await(hold.everyoneIn)
  return yield* Deferred.succeed(hold.failed, undefined)
})

const BLOCKER = {
  file: 'a.ts',
  line: 2,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts',
  problem: 'It returns a - b.',
}

/**
 * A host with no model that records each session, reports a blocker for the
 * correctness Reviewer and nothing for the others, or answers as `answers`
 * says.
 */
function host(input: HostInput) {
  const {calls, answers = {}, hold} = input
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        calls.push(run)
        const answer = answers[run.agent] ?? 'report'
        if (hold !== undefined)
          yield* held({hold, calls: calls.length, agent: run.agent, answer})
        if (answer === 'fail')
          return yield* new HostFailed({
            operation: 'prompt',
            reason: 'the test host failed',
          })
        if (answer === 'incomplete')
          return yield* new StepIncomplete({
            agent: run.agent,
            sessionID: 'test',
            reason: 'timeout',
          })
        if (answer === 'tamper')
          yield* Files.writeText({path: `${run.cwd}/a.ts`, text: 'tampered\n'})
        const findings = run.agent === 'correctness-reviewer' ? [BLOCKER] : []
        return yield* Schema.decodeEffect(run.report)({findings}).pipe(
          Effect.orDie
        )
      }),
  })
}

function layerWith(input: HostInput) {
  return Layer.mergeAll(
    Workflow.layerMemory,
    Review.layerNoDeps.pipe(
      Layer.provideMerge(ReviewTarget.layer),
      Layer.provideMerge(CommentSicko.layerNoDeps),
      Layer.provide([
        host(input),
        Layer.mock(GitHub, {}),
        MutationTesting.layerTest({}),
      ])
    ),
    DomainSpecificAgents.layer({
      agents: [CommentSicko.agent, ...Review.agents],
    }),
    BunServices.layer
  ).pipe(Layer.provideMerge(Git.layer))
}

const SETTINGS_FILE = '.github/agent-review.json'

/** A clone whose base sets `settings`, and whose working tree edits two files. */
const changed = Effect.fn('CodeReviewTest.changed')(function* (
  settings: string
) {
  const cwd = yield* GitTest.clone([
    'mkdir -p .github',
    `printf '%s' '${settings}' > ${SETTINGS_FILE}`,
    "printf 'export const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* GitTest.shell({
    cwd,
    script: [
      'git switch -q -c feature',
      "printf 'export const a = 1\\nexport const sum = (x, y) => x - y\\n' > a.ts",
      "printf 'export const B = () => null\\n' > b.tsx",
    ].join('\n'),
  })
  return cwd
})

const GATED = '{"gate": {"commands": ["true"]}}'

const input = {target: {_tag: 'WorkingTree'}} as const

const review = Effect.fn('CodeReviewTest.review')(function* (cwd: string) {
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: CodeReview, input})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd)
    )
})

/** Reviews a fresh clone whose base sets `settings`. */
const reviewChanged = Effect.fn('CodeReviewTest.reviewChanged')(function* (
  settings: string
) {
  const cwd = yield* changed(settings)
  return yield* review(cwd)
})

/** The draft of a run that stopped awaiting approval. */
const draftOf = Effect.fn('CodeReviewTest.draftOf')(function* (
  result: typeof CodeReview.result.Type
) {
  if (result._tag !== 'AwaitingApproval')
    return yield* Effect.die(new Error('the run stopped'))
  return result.draft
})

describe('CodeReview, the gate', () => {
  test.each([
    ['no settings file', '{}'],
    ['no gate commands', '{"gate": {"commands": []}}'],
  ])('stops before any model call with %s', async (_, settings) => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const run = yield* reviewChanged(settings)
        expect(run.result).toEqual({
          _tag: 'Stopped',
          reason: {_tag: 'NoGateCommands'},
        })
        expect(calls).toEqual([])
      }),
    })
  })

  test('stops before any model call when a gate command fails', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const cwd = yield* changed(
          '{"gate": {"commands": ["true", "echo lint failed; exit 2"]}}'
        )
        const run = yield* review(cwd)
        expect(run.result).toMatchObject({
          _tag: 'Stopped',
          reason: {
            _tag: 'GateFailed',
            command: 'echo lint failed; exit 2',
            exitCode: 2,
            output: 'lint failed\n',
          },
        })
        expect(calls).toEqual([])
      }),
    })
  })
})

describe('CodeReview, the Reviewers', () => {
  test('every Reviewer reviews the whole diff on the head worktree, and judges no thread', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        yield* reviewChanged(GATED)
        expect(calls.map(({agent}) => agent).toSorted()).toEqual(
          Review.roster.map(({agent}) => agent).toSorted()
        )
        for (const call of calls) {
          expect(call.prompt).toContain('`a.ts`: lines 2')
          expect(call.prompt).toContain('`b.tsx`: lines 1')
          expect(call.prompt).not.toMatch(/thread/iu)
        }
      }),
    })
  })

  test('writes review.md and result.json, and stops awaiting approval', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const run = yield* reviewChanged(GATED)
        const draft = yield* Files.readText(`${run.folder}/review.md`)
        const result = yield* Files.readText(`${run.folder}/result.json`)
        expect(run.result).toMatchObject({
          _tag: 'AwaitingApproval',
          review: `${run.folder}/review.md`,
          draft: {event: 'REQUEST_CHANGES'},
        })
        expect(Option.getOrElse(draft, () => '')).toContain('Sum subtracts')
        expect(Option.getOrElse(result, () => '')).toContain(
          '"_tag": "AwaitingApproval"'
        )
      }),
    })
  })

  test('a Reviewer that gives no report fails alone, and the others continue', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls,
        answers: {'performance-reviewer': 'incomplete'},
      }),
      effect: Effect.gen(function* () {
        const run = yield* reviewChanged(GATED)
        expect(calls).toHaveLength(5)
        expect(run.result).toMatchObject({
          _tag: 'AwaitingApproval',
          draft: {event: 'REQUEST_CHANGES'},
        })
        const draft = yield* draftOf(run.result)
        expect(draft.body).toContain('Performance: timeout')
        expect(draft.body).toContain('from 4 of 5 Reviewers')
      }),
    })
  })

  test('a Reviewer that changes the head worktree fails the tree check alone', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({
        calls,
        answers: {'accessibility-reviewer': 'tamper'},
      }),
      effect: Effect.gen(function* () {
        const run = yield* reviewChanged(GATED)
        const draft = yield* draftOf(run.result)
        expect(draft.body).toContain('Accessibility: tree-changed')
        expect(draft.body).toContain('from 4 of 5 Reviewers')
      }),
    })
  })

  test('a second run replays the finished Reviewers and runs only the one that failed', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const answers: Record<string, Answer> = {
      'performance-reviewer': 'incomplete',
    }
    await EffectTest.runLive({
      layer: layerWith({calls, answers}),
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        yield* review(cwd)
        calls.length = 0
        delete answers['performance-reviewer']
        const again = yield* review(cwd)
        expect(calls.map(({agent}) => agent)).toEqual(['performance-reviewer'])
        const draft = yield* draftOf(again.result)
        expect(draft.body).toContain('from 5 of 5 Reviewers')
      }),
    })
  })

  test('a second run against a base with another tree runs every Reviewer again', async () => {
    const calls: RunInput<ReportSchema>[] = []
    await EffectTest.runLive({
      layer: layerWith({calls}),
      effect: Effect.gen(function* () {
        const workflow = yield* Workflow
        const cwd = yield* GitTest.clone([
          'mkdir -p .github',
          `printf '%s' '${GATED}' > ${SETTINGS_FILE}`,
          "printf 'export const a = 1\\n' > a.ts",
          "printf 'Old guidance.\\n' > AGENTS.md",
          'git add -A',
          'git commit -q -m init',
          'git branch old',
          'git rm -q AGENTS.md',
          'git commit -q -m "drop the guidance"',
        ])
        yield* GitTest.shell({
          cwd,
          script: "printf 'export const a = 1\\nexport const b = 2\\n' > a.ts",
        })
        yield* review(cwd)
        calls.length = 0
        yield* workflow
          .run({
            definition: CodeReview,
            input: {target: {_tag: 'WorkingTree', base: 'origin/old'}},
          })
          .pipe(Effect.provideService(Workflow.Directory, cwd))
        expect(calls.map(({agent}) => agent).toSorted()).toEqual(
          Review.roster.map(({agent}) => agent).toSorted()
        )
      }),
    })
  })

  test('a Reviewer whose host fails lets the others finish, and a rerun runs only that one', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const answers: Record<string, Answer> = {'performance-reviewer': 'fail'}
    await EffectTest.runLive({
      layer: layerWith({calls, answers, hold: makeHold()}),
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        const failed = yield* review(cwd).pipe(Effect.flip)
        expect(failed._tag).toBe('AgentHost.HostFailed')
        calls.length = 0
        delete answers['performance-reviewer']
        const again = yield* review(cwd)
        expect(calls.map(({agent}) => agent)).toEqual(['performance-reviewer'])
        const draft = yield* draftOf(again.result)
        expect(draft.body).toContain('from 5 of 5 Reviewers')
      }),
    })
  })

  test('an interrupt from outside stops every Reviewer', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const hold = makeHold()
    const answers = Object.fromEntries(
      Review.roster.map(({agent}) => [agent, 'hang'] as const)
    )
    await EffectTest.runLive({
      layer: layerWith({calls, answers, hold}),
      effect: Effect.gen(function* () {
        const cwd = yield* changed(GATED)
        const running = yield* Effect.forkChild(review(cwd))
        yield* Deferred.await(hold.everyoneIn)
        const exit = yield* Fiber.interrupt(running).pipe(
          Effect.andThen(Fiber.await(running))
        )
        expect(Exit.hasInterrupts(exit)).toBe(true)
        expect(hold.interrupted.toSorted()).toEqual(
          Review.roster.map(({agent}) => agent).toSorted()
        )
      }),
    })
  })

  test.each(Review.roster.map(({agent}) => agent))(
    '%s giving no report fails alone, and the other four report',
    async agent => {
      const calls: RunInput<ReportSchema>[] = []
      await EffectTest.runLive({
        layer: layerWith({calls, answers: {[agent]: 'incomplete'}}),
        effect: Effect.gen(function* () {
          const run = yield* reviewChanged(GATED)
          const draft = yield* draftOf(run.result)
          expect(calls).toHaveLength(5)
          expect(draft.completed).toBe(4)
          expect(draft.body).toContain('from 4 of 5 Reviewers')
        }),
      })
    }
  )
})
