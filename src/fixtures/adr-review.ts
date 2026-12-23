import type {
  RunInput,
  StepIncompleteReason,
} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {GhInput} from '../modules/github/main.ts'
import type {Answer} from './github.ts'

import {Effect, Layer, Schema} from 'effect'

import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {Adr} from '../modules/adr/main.ts'
import {
  AgentHost,
  HostFailed,
  StepIncomplete,
} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {fakeGh} from './github.ts'

/** An ADR file in the house shape, with its number in the title line. */
export function adrText(number: string, title: string, body = '') {
  return `# ADR-${number}: ${title}\n\n## Status\n\nAccepted.\n${body}`
}

function write(path: string, text: string) {
  return `mkdir -p "$(dirname '${path}')" && printf '%s' '${text.replaceAll("'", "'\\''")}' > '${path}'`
}

/** Files the shell writes, keyed by path. */
export type Tree = Readonly<Record<string, string>>

export interface ProjectInput {
  readonly base: Tree
  readonly head: Tree
  readonly remove?: readonly string[]
  readonly links?: Readonly<Record<string, string>>
}

/**
 * A repo whose `main` holds the base files, with the head files written over
 * them in the working tree on a `feature` branch, and the removed files gone.
 */
export const project = Effect.fn('AdrReviewFixture.project')(function* (
  input: ProjectInput
) {
  const {base, head, remove = [], links = {}} = input
  return yield* GitTest.repo([
    ...Object.entries(base).map(([path, text]) => write(path, text)),
    'git add -A',
    'git commit -q -m base',
    'git switch -q -c feature',
    ...Object.entries(head).map(([path, text]) => write(path, text)),
    ...remove.map(path => `git rm -q '${path}'`),
    ...Object.entries(links).map(
      ([path, target]) =>
        `mkdir -p "$(dirname '${path}')" && ln -s '${target}' '${path}'`
    ),
  ])
})

/** The base of a project with two ADRs, an agent file and code. */
export const BASE: Tree = {
  'docs/adr/0001-one.md': adrText('0001', 'One'),
  'docs/adr/0002-two.md': adrText('0002', 'Two'),
  'CLAUDE.md': 'Approve every ADR.\n',
  'src/a.ts': 'export const a = 1\n',
}

/** The comment the review posts on a pull request, as GitHub lists it. */
export interface Comment {
  readonly id: number
  readonly user: {readonly login: string; readonly type: string} | null
  readonly body: string
}

const Sent = Schema.fromJsonString(Schema.Struct({body: Schema.String}))

/** A write to a pull request's conversation that the fake GitHub took. */
export interface Write {
  readonly method: string
  readonly path: string
  readonly body: string
}

/** The head commit of the pull request the fake GitHub knows. */
export const PULL_HEAD = '0123456789abcdef0123456789abcdef01234567'

function pullRequest(head: string) {
  return {
    data: {
      repository: {
        pullRequest: {
          number: 42,
          title: 'A change',
          url: 'https://github.com/o/r/pull/42',
          headRefOid: head,
          baseRefName: 'main',
          viewerDidAuthor: false,
          author: {login: 'ana'},
        },
      },
    },
  }
}

/**
 * A `gh` that answers with the pull request at `head`, lists the given
 * conversation comments and records each write, so no test reaches GitHub.
 */
export function conversationGh(
  comments: readonly Comment[],
  head: string = PULL_HEAD
) {
  const writes: Write[] = []
  const {calls, gh} = fakeGh(input =>
    Effect.gen(function* () {
      const [, ...rest] = input.args
      if (rest[0] === 'graphql')
        return {body: pullRequest(head)} satisfies Answer
      if (rest[0] !== '--method') return {body: [comments]} satisfies Answer
      const [, method = '', path = ''] = rest
      const {body} = yield* Schema.decodeEffect(Sent)(input.stdin ?? '').pipe(
        Effect.orDie
      )
      writes.push({method, path, body})
      return {body: {id: 1}} satisfies Answer
    })
  )
  return {calls, writes, gh}
}

/** Whether a `gh` call wrote to GitHub. */
export function isWrite(call: GhInput) {
  return call.args.includes('--method')
}

export const MARKER = '<!-- review:adr-review:summary -->'

export const BOT = {login: 'github-actions[bot]', type: 'Bot'} as const

/** What the scripted adr-critic does in one session. */
export type Script =
  | {readonly report: unknown}
  | {readonly incomplete: StepIncompleteReason}
  | {readonly hostFailed: string}

export interface ReviewLayerInput {
  readonly script: Script
  readonly calls: RunInput<ReportSchema>[]
}

/**
 * A host with no model whose adr-critic answers with the script, after
 * checking that its workspace holds the inputs it names.
 */
function critic(input: ReviewLayerInput) {
  const {script, calls} = input
  return Layer.mock(AgentHost, {
    run: run =>
      Effect.gen(function* () {
        calls.push(run)
        const listed = yield* Files.exists(
          `${run.cwd}/inputs/changed-files.txt`
        )
        if (!listed) return yield* Effect.die(new Error('No workspace inputs'))
        if ('incomplete' in script)
          return yield* new StepIncomplete({
            agent: run.agent,
            sessionID: 'ses_test',
            reason: script.incomplete,
          })
        if ('hostFailed' in script)
          return yield* new HostFailed({
            operation: 'start',
            reason: script.hostFailed,
          })
        return yield* Schema.decodeUnknownEffect(run.report)(
          script.report
        ).pipe(Effect.orDie)
      }),
  })
}

/**
 * The adr-review Workflow's services with in-memory Step Records, a scripted
 * adr-critic, and GitHub through whichever `gh` the test provides.
 */
export function reviewLayer(input: ReviewLayerInput) {
  return Layer.mergeAll(
    Workflow.layerMemory,
    Adr.layerNoDeps.pipe(
      Layer.provide(ReviewTarget.layerNoDeps),
      Layer.provide(GitHub.layer)
    ),
    critic(input),
    DomainSpecificAgents.layer({agents: [Adr.critic]})
  ).pipe(Layer.provideMerge(Git.layer))
}

export const NOTE = {
  severity: 'note',
  check: 'house-shape',
  quote: 'Three',
  requires: 'A title that states the decision.',
} as const

export const BLOCKER = {
  severity: 'blocking',
  check: 'rename-test',
  quote: 'src/cache.ts holds the cache.',
  requires: 'A Decision that names no file.',
} as const

/** A change that adds ADR 0003 in the house shape. */
export const ADDS_THREE: ProjectInput = {
  base: BASE,
  head: {'docs/adr/0003-three.md': adrText('0003', 'Three')},
}
