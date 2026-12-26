import type {OpenCode} from '@opencode/sdk/effect'

import {Integration} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  folders,
  layer,
  repo,
  REPORT,
  Report,
  REVIEWER,
  script,
  VALID,
} from '../../fixtures/agent-host.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {AgentHost} from './main.ts'

/**
 * A Claude Code that is not there, so Claude Agent never lists a model and
 * reports why, whatever the machine running the test has installed.
 */
const NO_CLAUDE = 'OPENCODE_CLAUDE_PATH'

const missingClaude = Effect.acquireRelease(
  Effect.sync(() => {
    const previous = Bun.env[NO_CLAUDE]
    Bun.env[NO_CLAUDE] = '/nonexistent/claude'
    return previous
  }),
  previous =>
    Effect.sync(() => {
      if (previous === undefined) delete Bun.env[NO_CLAUDE]
      else Bun.env[NO_CLAUDE] = previous
    })
)

interface RunInput {
  readonly modelSource: 'api-key' | 'subscription'
  readonly listsModel?: boolean
}

/**
 * Runs the reviewer once on the fake model with the given Model Source, and
 * returns the result and the host it ran on.
 */
const runOn = Effect.fn('AgentHostClaudeAgentTest.runOn')(function* (
  input: RunInput
) {
  yield* missingClaude
  const cwd = yield* repo()
  const model = yield* OpencodeTest.model({
    respond: script([OpencodeTest.toolCall('call-1', REPORT, VALID)]),
    claudeAgentVariant: input.listsModel === true ? 'medium' : undefined,
  })
  const {agents, skills} = yield* folders(REVIEWER)
  const hosts: OpenCode.Interface[] = []
  const host = yield* AgentHost
  const result = yield* host
    .run({agent: 'reviewer', report: Report, cwd, prompt: 'Review a.ts.'})
    .pipe(
      Effect.provideService(AgentHost.CreateHost, options =>
        Effect.tap(model.create(options), opencode =>
          Effect.sync(() => hosts.push(opencode))
        )
      ),
      Effect.provideService(AgentHost.Skills, [skills]),
      Effect.provideService(AgentHost.Logs, `${cwd}/.operator/agent-sessions`),
      Effect.provideService(AgentHost.ClaudeAgentReady, '3 seconds'),
      Effect.provideService(DomainSpecificAgents.Directory, agents),
      Effect.provideService(
        DomainSpecificAgents.ModelSource,
        input.modelSource
      ),
      Effect.result
    )
  return {result, opencode: hosts[0], cwd}
})

interface ConnectionsInput {
  readonly opencode: OpenCode.Interface | undefined
  readonly directory: string
}

/** The Claude Agent connections the host holds. */
const connectionsOf = Effect.fn('AgentHostClaudeAgentTest.connectionsOf')(
  function* (input: ConnectionsInput) {
    const {opencode, directory} = input
    if (opencode === undefined) return []
    const found = yield* opencode.integration
      .get({
        integrationID: Integration.ID.make('claude-agent'),
        location: {directory},
      })
      .pipe(Effect.option)
    return Option.match(found, {
      onNone: () => [],
      onSome: ({data}) => data.connections,
    })
  }
)

describe('AgentHost.run on a subscription', () => {
  test('connects Claude Agent, then fails with its own reason when it lists no model', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result, opencode, cwd} = yield* runOn({
          modelSource: 'subscription',
        })
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {
            _tag: 'AgentHost.HostFailed',
            operation: 'connect Claude Agent',
          },
        })
        expect(String(result)).toContain('not found at /nonexistent/claude')
        const connections = yield* connectionsOf({opencode, directory: cwd})
        expect(connections).toHaveLength(1)
      }),
    }))

  test('runs the session on Claude Agent once it lists the model', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result, opencode, cwd} = yield* runOn({
          modelSource: 'subscription',
          listsModel: true,
        })
        expect(result).toMatchObject({_tag: 'Success', success: VALID})
        const connections = yield* connectionsOf({opencode, directory: cwd})
        expect(connections).toHaveLength(1)
      }),
    }))

  test('never connects Claude Agent on the API key', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result, opencode, cwd} = yield* runOn({modelSource: 'api-key'})
        expect(result).toMatchObject({_tag: 'Success', success: VALID})
        const connections = yield* connectionsOf({opencode, directory: cwd})
        expect(connections).toEqual([])
      }),
    }))
})
