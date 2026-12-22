import type {Request, Response} from '../../fixtures/agent-host.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Git} from '../git/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

const REPORT = 'correctness_report'

const layer = Review.layer.pipe(
  Layer.provideMerge(DomainSpecificAgents.layer({agents: Review.agents})),
  Layer.provideMerge(ReviewTarget.layer),
  Layer.provideMerge(Git.layer)
)

const encodeRequest = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

function isPrimary(request: Request) {
  return request.tools.some(tool => tool.name === REPORT)
}

/** Answers each primary request with the next response, and titles with text. */
function script(responses: readonly ((request: Request) => Response)[]) {
  let primary = 0
  return (request: Request): Response => {
    if (!isPrimary(request)) return OpencodeTest.text('title', 'title')
    primary += 1
    return (
      responses[primary - 1]?.(request) ??
      OpencodeTest.text('Done.', `done-${primary}`)
    )
  }
}

/** A clone whose working tree edits its own skill, doc and agent instructions. */
const changed = Effect.fn('ReviewHostTest.changed')(function* () {
  const cwd = yield* GitTest.clone([
    'mkdir -p .agents/skills/house-rules docs',
    "printf -- '---\\nname: house-rules\\ndescription: Base house rules.\\n---\\n\\nBase body.\\n' > .agents/skills/house-rules/SKILL.md",
    'mkdir -p docs/adr',
    "printf 'BASE DOC\\n' > docs/errors.md",
    "printf 'BASE ADR\\n' > docs/adr/0001-sums.md",
    "printf 'BASE AGENTS\\n' > AGENTS.md",
    "printf 'export const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* GitTest.shell({
    cwd,
    script: [
      "printf 'export const a = 1\\nexport const b = 2\\n' > a.ts",
      "printf -- '---\\nname: house-rules\\ndescription: Head house rules.\\n---\\n\\nHead body.\\n' > .agents/skills/house-rules/SKILL.md",
      "printf 'HEAD DOC\\n' > docs/errors.md",
      "printf 'HEAD ADR\\n' > docs/adr/0001-sums.md",
      "printf 'HEAD AGENTS\\n' > AGENTS.md",
    ].join('\n'),
  })
  return cwd
})

/** The doc and the ADR the Reviewer's plan names, as paths in the project. */
const SETTINGS = {
  'review-correctness': {docs: ['docs/errors.md']},
  adrs: {
    'docs/adr/0001-sums.md': {
      reviewers: ['review-correctness' as const],
      paths: ['**'],
    },
  },
}

/** Every string a request holds, at any depth. */
function stringsIn(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(inner => stringsIn(inner))
}

/** The absolute path the Reviewer's first message names for a project path. */
function named(request: Request, path: string) {
  const mention = stringsIn(request)
    .flatMap(text => text.split('`'))
    .find(quoted => quoted.startsWith('/') && quoted.endsWith(`/${path}`))
  return mention ?? 'not-named'
}

/**
 * Reviews the change on a real host whose model reads the copies its first
 * message names.
 */
const reviewOnHost = Effect.fn('ReviewHostTest.reviewOnHost')(function* () {
  const cwd = yield* changed()
  const targets = yield* ReviewTarget
  const review = yield* Review
  const snapshot = yield* targets.snapshot({cwd, target: {_tag: 'WorkingTree'}})
  const worktrees = yield* targets.worktrees({cwd, snapshot})
  const model = yield* OpencodeTest.model({
    respond: script([
      request =>
        OpencodeTest.toolCall('call-doc', 'read', {
          path: named(request, 'docs/errors.md'),
        }),
      request =>
        OpencodeTest.toolCall('call-agents', 'read', {
          path: named(request, 'AGENTS.md'),
        }),
      request =>
        OpencodeTest.toolCall('call-adr', 'read', {
          path: named(request, 'docs/adr/0001-sums.md'),
        }),
      () => OpencodeTest.toolCall('call-code', 'read', {path: 'a.ts'}),
      () => OpencodeTest.toolCall('call-report', REPORT, {findings: []}),
    ]),
  })
  const files = snapshot._tag === 'WorkingTree' ? snapshot.files : []
  const plan = yield* review.plan({files, settings: SETTINGS})
  const [reviewer] = plan.reviewers
  if (reviewer === undefined) return yield* Effect.die('no Reviewer')
  const report = yield* review
    .review({reviewer, files: plan.files, snapshot, worktrees})
    .pipe(
      Effect.provideService(AgentHost.CreateHost, model.create),
      Effect.provideService(AgentHost.Logs, `${cwd}/.operator/sessions`),
      Effect.provideService(DomainSpecificAgents.Profile, 'ci')
    )
  const requests = yield* model.requests
  const seen = yield* Effect.forEach(
    requests.filter(request => isPrimary(request)),
    request => encodeRequest(request).pipe(Effect.orDie),
    {concurrency: 1}
  )
  return {report, seen}
})

describe('Review.review on a real host', () => {
  test('a change that edits a skill, a doc, an ADR or AGENTS.md does not change what the Reviewer loads', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {report, seen} = yield* reviewOnHost()
        const all = seen.join('\n')
        expect(report).toEqual({findings: []})
        expect(seen[0]).toContain('Base house rules.')
        expect(all).toContain('BASE DOC')
        expect(all).toContain('BASE AGENTS')
        expect(all).toContain('BASE ADR')
        expect(all).toContain('export const b = 2')
        expect(all).not.toMatch(
          /Head house rules|HEAD DOC|HEAD ADR|HEAD AGENTS/u
        )
      }),
    }))
})
