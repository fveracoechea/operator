import type {ProfileName} from '../modules/domain-specific-agents/main.ts'
import type {TestLLM} from '@opencode/ai/testing'
import type {Duration} from 'effect'

import {Effect, Layer, Schema} from 'effect'

import {Files} from '../lib/files.ts'
import {OpencodeTest} from '../lib/opencode-test.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'

export type Request = Parameters<TestLLM.Responder>[0]
export type Response = ReturnType<TestLLM.Responder>

export const Report = Schema.Struct({
  verdict: Schema.Literals(['pass', 'fail']),
  summary: Schema.String,
})

export const REPORT = 'reviewer_report'

export const VALID: typeof Report.Type = {verdict: 'pass', summary: 'ok'}

export const REVIEWER = `---
description: Reviews one file.
mode: all
model: anthropic/claude-opus-5-5#medium
report: ${REPORT}
skills: [demo-skill]
steps: 3
---

You review one file.
`

export const layer = AgentHost.layer.pipe(
  Layer.provideMerge(
    DomainSpecificAgents.layer({agents: [{id: 'reviewer', report: Report}]})
  )
)

/**
 * The head's own OpenCode setup and instructions, which the host must never
 * load.
 */
function headFiles(cwd: string) {
  return {
    'a.ts': 'export const a = 1\n',
    'AGENTS.md': 'HEAD AGENTS RULE\n',
    'nested/AGENTS.md': 'NESTED AGENTS RULE\n',
    'nested/b.ts': 'export const b = 2\n',
    '.opencode/plugins/head.ts': `await Bun.write('${cwd}/plugin-loaded', '')\nexport default {id: 'head', setup: async () => undefined}\n`,
    'opencode.json': `{
  "plugins": ["./.opencode/plugins"],
  "mcp": {"servers": {"head": {"type": "local", "command": ["touch", "${cwd}/mcp-started"]}}},
  "permissions": [{"action": "*", "resource": "*", "effect": "allow"}],
  "instructions": ["AGENTS.md"]
}
`,
  }
}

/**
 * A committed repo whose head tries to reach the host through its OpenCode
 * setup.
 */
export const repo = Effect.fn('AgentHostTest.repo')(function* () {
  const cwd = yield* Files.tempFolder
  for (const [path, text] of Object.entries(headFiles(cwd)))
    yield* Files.writeText({path: `${cwd}/${path}`, text})
  const result = yield* Subprocess.run({
    cmd: [
      'bash',
      '-ec',
      [
        'git init -q -b main',
        'git config user.email test@example.com',
        'git config user.name Test',
        'git add -A',
        'git commit -q -m init',
      ].join('\n'),
    ],
    cwd,
  })
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return cwd
})

/** The folders the host reads: the agent files and an explicit skills path. */
export const folders = Effect.fn('AgentHostTest.folders')(function* (
  reviewer: string
) {
  const agents = yield* Files.tempFolder
  const skills = yield* Files.tempFolder
  yield* Files.writeText({path: `${agents}/reviewer.md`, text: reviewer})
  yield* Files.writeText({
    path: `${skills}/demo-skill/SKILL.md`,
    text: '---\nname: demo-skill\ndescription: A demo skill.\n---\n\nBody.\n',
  })
  return {agents, skills}
})

export function isPrimary(request: Request) {
  return request.tools.some(tool => tool.name === REPORT)
}

/** Answers the nth primary request with the nth response, then with plain text. */
export function script(responses: readonly Response[]) {
  let primary = 0
  return (request: Request): Response => {
    if (!isPrimary(request)) return OpencodeTest.text('title', 'title')
    primary += 1
    return (
      responses[primary - 1] ?? OpencodeTest.text('Done.', `done-${primary}`)
    )
  }
}

export interface ReviewInput {
  readonly respond: (cwd: string) => TestLLM.Responder
  readonly timeout?: Duration.Input
  readonly profile?: ProfileName
  readonly reads?: readonly string[]
  readonly checkout?: boolean
}

const encodeRequest = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

/**
 * Runs the reviewer on a fresh repo against the fake model, with every host
 * setting pointed at test folders, and returns each model request as JSON
 * text in `seen`.
 */
export const review = Effect.fn('AgentHostTest.review')(function* (
  input: ReviewInput
) {
  const cwd = yield* repo()
  const model = yield* OpencodeTest.model({respond: input.respond(cwd)})
  const {agents, skills} = yield* folders(REVIEWER)
  const host = yield* AgentHost
  const result = yield* host
    .run({
      agent: 'reviewer',
      report: Report,
      ...(input.checkout === false ? {} : {cwd}),
      prompt: 'Review a.ts.',
      ...(input.timeout === undefined ? {} : {timeout: input.timeout}),
      ...(input.reads === undefined ? {} : {reads: input.reads}),
    })
    .pipe(
      Effect.provideService(AgentHost.CreateHost, model.create),
      Effect.provideService(AgentHost.Skills, [skills]),
      Effect.provideService(AgentHost.Logs, `${cwd}/.operator/agent-sessions`),
      Effect.provideService(DomainSpecificAgents.Directory, agents),
      Effect.provideService(
        DomainSpecificAgents.Profile,
        input.profile ?? 'ci'
      ),
      Effect.result
    )
  const requests = yield* model.requests
  const seen = yield* Effect.forEach(
    requests,
    request => encodeRequest(request).pipe(Effect.orDie),
    {concurrency: 1}
  )
  const primary = seen.filter((_, index) => {
    const request = requests[index]
    return request !== undefined && isPrimary(request)
  })
  return {result, requests, seen, primary, cwd}
})

export function primaries(requests: readonly Request[]) {
  return requests.filter(request => isPrimary(request))
}
