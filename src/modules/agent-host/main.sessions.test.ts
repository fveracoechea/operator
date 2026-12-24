import type {CreateHostFn} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  folders,
  layer,
  repo,
  REPORT,
  Report,
  review,
  REVIEWER,
  VALID,
} from '../../fixtures/agent-host.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {AgentHost} from './main.ts'

const EXPLORER = 'You are a file search specialist'

interface RunInput {
  readonly create: (model: CreateHostFn) => CreateHostFn
}

/** Runs the reviewer on a model that never answers, on the host `create` gives. */
const runOn = Effect.fn('AgentHostTest.runOn')(function* (input: RunInput) {
  const cwd = yield* repo()
  const model = yield* OpencodeTest.model({respond: () => OpencodeTest.hang})
  const {agents, skills} = yield* folders(REVIEWER)
  const host = yield* AgentHost
  return yield* host
    .run({
      agent: 'reviewer',
      report: Report,
      cwd,
      prompt: 'Review a.ts.',
      timeout: '300 millis',
    })
    .pipe(
      Effect.provideService(AgentHost.CreateHost, input.create(model.create)),
      Effect.provideService(AgentHost.StopTimeout, '300 millis'),
      Effect.provideService(AgentHost.Skills, [skills]),
      Effect.provideService(AgentHost.Logs, `${cwd}/.operator/agent-sessions`),
      Effect.provideService(DomainSpecificAgents.Directory, agents),
      Effect.result
    )
})

describe('AgentHost.run child sessions', () => {
  test('gives a subagent the tools of the session that started it, and no closed tool', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        let started = false
        let answered = false
        const {requests, result} = yield* review({
          profile: 'local',
          respond: () => request => {
            if (request.system.some(part => part.text.includes(EXPLORER))) {
              answered = true
              return OpencodeTest.text('Found a.ts.', 'child')
            }
            if (answered) return OpencodeTest.toolCall('call-1', REPORT, VALID)
            if (started) return OpencodeTest.text('Waiting.', 'waiting')
            started = true
            return OpencodeTest.toolCall('call-child', 'subagent', {
              agent: 'explore',
              description: 'look',
              prompt: 'Look around.',
            })
          },
        })
        const child = requests.filter(request =>
          request.system.some(part => part.text.includes(EXPLORER))
        )
        const tools = child.map(request =>
          request.tools.map(tool => tool.name).toSorted()
        )
        expect(result._tag).toBe('Success')
        expect(tools).toEqual([
          [
            'edit',
            'glob',
            'grep',
            'read',
            REPORT,
            'shell',
            'skill',
            'subagent',
            'webfetch',
            'websearch',
            'write',
          ],
        ])
      }),
    }))
})

describe('AgentHost.run host failures', () => {
  test('gives up on a timed-out session that never stops', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const result = yield* runOn({
          create: model => options =>
            model(options).pipe(
              Effect.map(host => ({
                ...host,
                sessions: {...host.sessions, interrupt: () => Effect.never},
              }))
            ),
        })
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'AgentHost.StepIncomplete', reason: 'timeout'},
        })
      }),
    }))

  test('keeps the cause of a host that fails to start', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const boom = new Error('no host today')
        const result = yield* runOn({create: () => () => Effect.fail(boom)})
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'AgentHost.HostFailed', operation: 'start'},
        })
        expect(
          result._tag === 'Failure' && '_tag' in result.failure
            ? result.failure
            : undefined
        ).toHaveProperty('cause', boom)
      }),
    }))
})
