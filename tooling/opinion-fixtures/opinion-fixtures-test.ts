import type {RunInput} from '../../src/modules/agent-host/main.ts'
import type {ReportSchema} from '../../src/modules/domain-specific-agents/main.ts'
import type {Mode} from './judge.ts'

import {Deferred, Effect, Layer, Schema} from 'effect'

import {GitTest} from '../../src/lib/git-test.ts'
import {
  AgentHost,
  HostFailed,
  StepIncomplete,
} from '../../src/modules/agent-host/main.ts'
import {CommentSicko} from '../../src/modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {Git} from '../../src/modules/git/main.ts'
import {GitHub} from '../../src/modules/github/main.ts'
import {MutationTesting} from '../../src/modules/mutation-testing/main.ts'
import {ReviewTarget} from '../../src/modules/review-target/main.ts'
import {Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {Workflow} from '../../src/modules/workflow/main.ts'
import {OpinionFixtures} from './opinion-fixtures.ts'

export type Answer = 'cite' | 'quiet' | 'incomplete' | 'fail' | 'die' | 'hang'

/** The opinion each fake Reviewer cites when it answers `cite`. */
const OPINIONS: Readonly<Record<string, readonly [string, string]>> = {
  'architecture-reviewer': [
    'misplaced-code',
    'Import from the file that defines the code, not through a barrel',
  ],
  'performance-reviewer': [
    're-render',
    'Refetch a rare event on window focus, not by polling',
  ],
}

interface Session {
  readonly agent: string
  readonly cwd: string | undefined
  readonly reads: readonly string[]
  readonly skills: readonly string[]
}

/**
 * The end of the failed session's branch of the fan-out, where the others go
 * on.
 */
export type Release = 'at-failure' | 'after-worktree' | 'after-host'

/**
 * Holds every other session until the failed session's branch has ended, opens
 * `started` once `hangs` sessions hang, and records each one an interrupt
 * stops.
 */
interface Hold {
  readonly release: Release
  readonly released: Deferred.Deferred<void>
  readonly failures: string[]
  readonly started: Deferred.Deferred<void>
  readonly hangs: number
  readonly interrupted: string[]
}

interface HostInput {
  readonly answers: Record<string, Answer[]>
  readonly sessions: Session[]
  readonly hosts: {count: number}
  readonly hold?: Hold
}

interface HeldInput {
  readonly hold: Hold
  readonly sessions: number
  readonly agent: string
  readonly answer: Answer
}

const held = Effect.fn('OpinionFixturesTest.held')(function* (
  input: HeldInput
) {
  const {hold, sessions, agent, answer} = input
  const started =
    sessions === hold.hangs
      ? Deferred.succeed(hold.started, undefined)
      : Effect.void
  if (answer === 'hang')
    return yield* started.pipe(
      Effect.andThen(Effect.never),
      Effect.onInterrupt(() => Effect.sync(() => hold.interrupted.push(agent)))
    )
  if (answer !== 'fail' && answer !== 'die')
    return yield* Deferred.await(hold.released)
  hold.failures.push(agent)
  if (hold.release === 'at-failure')
    yield* Deferred.succeed(hold.released, undefined)
})

interface MakeHoldInput {
  readonly release?: Release
  readonly hangs?: number
}

function makeHold(input: MakeHoldInput = {}): Hold {
  const {release = 'at-failure', hangs = 0} = input
  return {
    release,
    released: Deferred.makeUnsafe(),
    failures: [],
    started: Deferred.makeUnsafe(),
    hangs,
    interrupted: [],
  }
}

/** Releases the held sessions once a failure's head worktree is removed. */
function watchedGit(hold: Hold) {
  return Layer.effect(
    Git,
    Effect.gen(function* () {
      const git = yield* Git
      return {
        ...git,
        worktree: worktreeInput =>
          Effect.addFinalizer(() =>
            hold.release === 'after-worktree' && hold.failures.length > 0
              ? Deferred.succeed(hold.released, undefined)
              : Effect.void
          ).pipe(Effect.andThen(git.worktree(worktreeInput))),
      }
    })
  ).pipe(Layer.provide(Git.layer))
}

interface ReportInput {
  run: RunInput<ReportSchema>
  answer: Answer
}

function report(input: ReportInput) {
  const {run, answer} = input
  const [category, heading] = OPINIONS[run.agent] ?? ['', '']
  const findings =
    answer === 'cite'
      ? [
          {
            file: 'src/routes/receipt.tsx',
            line: 1,
            tier: 'nice-to-have',
            category,
            title: 'Breaks the opinion',
            problem: 'The diff breaks the opinion.',
            source: {kind: 'opinion', heading},
          },
        ]
      : []
  return Schema.decodeUnknownEffect(run.report)({findings}).pipe(Effect.orDie)
}

/**
 * A host with no model, built once per Reviewer's scratch repo, that answers
 * each agent's sessions in the order `answers` gives.
 */
function host(input: HostInput) {
  const {answers, sessions, hosts, hold} = input
  const served = {failed: false}
  return Layer.effect(
    AgentHost,
    Effect.gen(function* () {
      hosts.count += 1
      yield* Effect.addFinalizer(() =>
        hold?.release === 'after-host' && served.failed
          ? Deferred.succeed(hold.released, undefined)
          : Effect.void
      )
      return {
        run: run =>
          Effect.gen(function* () {
            sessions.push({
              agent: run.agent,
              cwd: run.cwd,
              reads: run.reads ?? [],
              skills: yield* AgentHost.Skills,
            })
            const answer = answers[run.agent]?.shift() ?? 'quiet'
            if (hold !== undefined)
              yield* held({
                hold,
                sessions: sessions.length,
                agent: run.agent,
                answer,
              })
            served.failed ||= answer === 'fail'
            if (answer === 'die')
              return yield* Effect.die(new Error('the test host died'))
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
            return yield* report({run, answer})
          }),
      }
    })
  )
}

const layer = Layer.mergeAll(
  Workflow.layer,
  Skills.layer,
  DomainSpecificAgents.layer({agents: Review.agents})
).pipe(Layer.provideMerge(Git.layer))

function reviewLayer(input: HostInput) {
  return Review.layerNoDeps.pipe(
    Layer.provide(CommentSicko.layerNoDeps),
    Layer.provide([
      host(input),
      ReviewTarget.layer,
      Git.layer,
      Layer.mock(GitHub, {}),
      MutationTesting.layerTest({}),
    ])
  )
}

const directory = GitTest.repo([
  "printf 'operator\\n' > README.md",
  'git add -A',
  'git commit -q -m init',
])

interface RunFixturesInput {
  readonly cwd: string
  readonly host: HostInput
  readonly fixtures: readonly string[]
  readonly mode: Mode
}

const runFixtures = Effect.fn('OpinionFixturesTest.runFixtures')(function* (
  input: RunFixturesInput
) {
  const {cwd, fixtures, mode, host: hostInput} = input
  const workflow = yield* Workflow
  const run = workflow
    .run({definition: OpinionFixtures, input: {fixtures, mode}})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(OpinionFixtures.ReviewLayer, reviewLayer(hostInput))
    )
  return yield* hostInput.hold === undefined
    ? run
    : run.pipe(Effect.provide(watchedGit(hostInput.hold)))
})

function fresh(answers: Record<string, Answer[]>, hold?: Hold): HostInput {
  return {answers, sessions: [], hosts: {count: 0}, hold}
}

const TWO_ATTEMPTS: Mode = {_tag: 'Attempts', count: 2}

/**
 * The opinion fixtures Workflow on a fake host, for the tests of its Reviewer
 * Steps, replays and failures.
 */
export const OpinionFixturesTest = {
  layer,
  directory,
  runFixtures,
  fresh,
  makeHold,
  TWO_ATTEMPTS,
}
