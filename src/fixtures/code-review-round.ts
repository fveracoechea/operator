import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {
  Conversation,
  GitHubErrorReason,
  PullReview,
  ReviewThread,
  TestWrite,
} from '../modules/github/main.ts'
import type {TestProject} from '../modules/mutation-testing/main.ts'
import type {
  RosterId,
  RoundContext,
  RoundMarker,
  Tier,
} from '../modules/review/main.ts'
import type {Codec, WorkflowDefinition} from '../modules/workflow/main.ts'

import {BunServices} from '@effect/platform-bun'
import {Effect, Layer, Option, Schema} from 'effect'

import {GitTest} from '../lib/git-test.ts'
import {AgentHost, StepIncomplete} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git, Sha} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {FindingId, Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AUTHOR, BOT} from './review-markers.ts'
import {TestTerminal} from './test-terminal.ts'

/** The report each agent gives, by agent id, where a missing one is clean. */
export type Scripts = Readonly<Record<string, unknown>>

/** A Reviewer that gives no report, as a model that times out does. */
export const NO_REPORT = Symbol('no report')

export interface RoundLayerInput {
  readonly calls: RunInput<ReportSchema>[]
  readonly scripts?: Scripts
  readonly conversation?: Conversation
  readonly writes: TestWrite[]
  readonly author?: string
  readonly reject?: (write: TestWrite) => GitHubErrorReason | undefined
  readonly reads?: {count: number}
  readonly seed?: Seed
  readonly mutation?: TestProject
}

/**
 * A conversation a test sets once it knows its commits, which the fake shows
 * before everything written since, and the head the pull request is at now.
 */
export interface Seed {
  current?: Conversation
  head?: Sha
}

function seeded(seed: Seed | undefined, conversation: Conversation) {
  const earlier = seed?.current
  if (earlier === undefined) return conversation
  return {
    reviews: [...earlier.reviews, ...conversation.reviews],
    threads: [...earlier.threads, ...conversation.threads],
    labels: [...new Set([...earlier.labels, ...conversation.labels])],
    labelEvents: [...earlier.labelEvents, ...conversation.labelEvents],
  }
}

function host(input: RoundLayerInput) {
  const {calls, scripts = {}} = input
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        calls.push(run)
        const scripted = scripts[run.agent] ?? {findings: []}
        if (scripted === NO_REPORT)
          return yield* new StepIncomplete({
            agent: run.agent,
            sessionID: 'ses_test',
            reason: 'timeout',
          })
        return yield* Schema.decodeEffect(run.report)(scripted).pipe(
          Effect.orDie
        )
      }),
  })
}

/**
 * GitHub with pull request 7 and the conversation a test gives it, which
 * counts each live read and records every write.
 */
function github(input: RoundLayerInput) {
  const {conversation, writes, author = AUTHOR, reject, reads, seed} = input
  const fake = GitHub.layerTest({
    viewer: BOT,
    pulls: [
      {
        pull: {
          number: 7,
          title: 'Add sum',
          url: 'https://github.com/o/r/pull/7',
          author,
          headSha: Sha.make('f'.repeat(40)),
          baseBranch: 'main',
          viewerDidAuthor: false,
        },
        ...(conversation === undefined ? {} : {conversation}),
      },
    ],
    writes,
    ...(reject === undefined ? {} : {reject}),
  })
  return Layer.effect(
    GitHub,
    GitHub.useSync(service => ({
      ...service,
      pullRequest: request =>
        service
          .pullRequest(request)
          .pipe(
            Effect.map(pull =>
              seed?.head === undefined ? pull : {...pull, headSha: seed.head}
            )
          ),
      conversation: request => {
        if (reads !== undefined) reads.count += 1
        return service
          .conversation(request)
          .pipe(Effect.map(current => seeded(seed, current)))
      },
    }))
  ).pipe(Layer.provide(fake))
}

/**
 * The code-review Workflow's services for a Round on pull request 7, with a
 * scripted host and a GitHub fake that keeps the pull request's conversation.
 */
export function roundLayer(input: RoundLayerInput) {
  return Layer.mergeAll(
    Workflow.layerMemory,
    Review.layerNoDeps.pipe(
      Layer.provideMerge(ReviewTarget.layerNoDeps),
      Layer.provideMerge(github(input)),
      Layer.provideMerge(CommentSicko.layerNoDeps),
      Layer.provide([
        host(input),
        MutationTesting.layerTest(input.mutation ?? {}),
      ])
    ),
    DomainSpecificAgents.layer({
      agents: [CommentSicko.agent, ...Review.agents],
    }),
    BunServices.layer,
    TestTerminal.layer()
  ).pipe(Layer.provideMerge(Git.layer))
}

/** The Round a CI caller runs as the bot, from GitHub run `run`. */
export function roundOf(
  run: number,
  overrides: Partial<RoundContext> = {}
): RoundContext {
  return {
    run,
    bot: BOT,
    approval: true,
    team: 'terzo-ai/frontend',
    ...overrides,
  }
}

export const BLOCKER = {
  file: 'a.ts',
  line: 2,
  tier: 'blocker',
  category: 'logic-bug',
  title: 'Sum subtracts',
  problem: 'It returns a - b.',
}

export const NICE = {
  file: 'b.tsx',
  line: 1,
  tier: 'nice-to-have',
  category: 'collection-work',
  title: 'Scan in a loop',
  problem: 'It scans the list per item.',
}

/** An author on the approval list. */
export const LISTED = 'fveracoechea'

export const ALL_PASSED = {
  'review-correctness': 'passed',
  'review-frontend-quality': 'passed',
  'review-architecture': 'passed',
  'review-performance': 'passed',
  'review-accessibility': 'passed',
} as const

export interface RunSelectedInput<I extends Codec, O extends Codec, E, R> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly input: I['Type']
  readonly cwd: string
  readonly steps?: readonly string[]
}

/** Runs a Workflow in `cwd` with only the given Steps selected, or all. */
export const runSelected = Effect.fn('CodeReviewRoundFixture.runSelected')(
  function* <I extends Codec, O extends Codec, E, R>(
    input: RunSelectedInput<I, O, E, R>
  ) {
    const {definition, cwd, steps} = input
    const workflow = yield* Workflow
    return yield* workflow
      .run({definition, input: input.input})
      .pipe(
        Effect.map(Workflow.finished),
        Effect.provideService(Workflow.Directory, cwd),
        Effect.provideService(
          Workflow.Steps,
          steps === undefined ? Option.none() : Option.some(steps)
        )
      )
  }
)

/** The reviews the fake took, in the order it took them. */
export function reviewsIn(writes: readonly TestWrite[]) {
  return writes.flatMap(write =>
    write._tag === 'Review' ? [write.review] : []
  )
}

/** The head of pull request 7 in a clone. */
export const headOf = Effect.fn('CodeReviewRoundFixture.headOf')(function* (
  cwd: string
) {
  const head = yield* GitTest.shell({
    cwd,
    script: 'git rev-parse refs/remotes/origin/feature',
  })
  return Sha.make(head)
})

interface BotRoundInput {
  readonly id: number
  readonly state: string
  readonly marker: RoundMarker
}

/** A review the bot posted for an earlier Round, with its marker last. */
export const botRound = Effect.fn('CodeReviewRoundFixture.botRound')(function* (
  input: BotRoundInput
) {
  const {id, state, marker} = input
  const hidden = yield* Review.roundMarker(marker)
  return {
    id,
    state,
    author: BOT,
    body: `## Round ${marker.round}\n\n${hidden}`,
  } satisfies PullReview
})

interface BotThreadInput {
  readonly id: number
  readonly reviewer: RosterId
  readonly fingerprint: string
  readonly tier: Tier
  readonly title: string
  readonly path: string
  readonly line: number
  readonly comment?: string
}

/** An open finding thread the bot opened in an earlier Round. */
export const botThread = Effect.fn('CodeReviewRoundFixture.botThread')(
  function* (input: BotThreadInput) {
    const {id, reviewer, tier, title, path, line, comment} = input
    const fingerprint = FindingId.make(input.fingerprint)
    const hidden = yield* Review.findingMarker({
      reviewer,
      fingerprint,
      tier,
      title,
      ...(comment === undefined ? {} : {comment}),
    })
    return {
      id: `PRRT_${id}`,
      resolved: false,
      path,
      line,
      comments: [
        {
          id,
          author: BOT,
          body: `**${title}**\n\n${hidden}`,
          url: `https://github.com/o/r/pull/7#discussion_r${id}`,
        },
      ],
    } satisfies ReviewThread
  }
)

export interface ConversationOfInput {
  readonly reviews?: readonly PullReview[]
  readonly threads?: readonly ReviewThread[]
  readonly labels?: readonly string[]
  readonly labelEvents?: Conversation['labelEvents']
}

/** A conversation with only what a test gives it. */
export function conversationOf(input: ConversationOfInput): Conversation {
  const {reviews = [], threads = [], labels = [], labelEvents = []} = input
  return {reviews, threads, labels, labelEvents}
}
