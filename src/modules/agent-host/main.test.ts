import {describe, expect, test} from 'bun:test'
import {Effect, Option, Result} from 'effect'

import {
  isPrimary,
  layer,
  REPORT,
  review,
  script,
  VALID,
} from '../../fixtures/agent-host.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {Subprocess} from '../../lib/subprocess.ts'

describe('AgentHost.run', () => {
  test('returns the report the agent called its report tool with, decoded', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result} = yield* review({
          respond: () =>
            script([OpencodeTest.toolCall('call-1', REPORT, VALID)]),
        })
        expect(result).toEqual(Result.succeed(VALID))
      }),
    }))

  test('sends a malformed report back to the model, which calls the tool again', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result, primary} = yield* review({
          respond: () =>
            script([
              OpencodeTest.toolCall('call-bad', REPORT, {verdict: 'maybe'}),
              OpencodeTest.toolCall('call-good', REPORT, VALID),
            ]),
        })
        expect(result).toEqual(Result.succeed(VALID))
        expect(primary[1]).toContain(
          `Invalid arguments for tool \\"${REPORT}\\"`
        )
      }),
    }))

  test('fails with StepIncomplete when the session ends without a report', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result} = yield* review({respond: () => script([])})
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'AgentHost.StepIncomplete', reason: 'no-report'},
        })
      }),
    }))

  test('fails with StepIncomplete when the agent runs out of steps', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const read = OpencodeTest.toolCall('call-read', 'read', {path: 'a.ts'})
        const {result} = yield* review({
          respond: () => script([read, read, read]),
        })
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {
            _tag: 'AgentHost.StepIncomplete',
            reason: 'steps-exhausted',
          },
        })
      }),
    }))

  test('fails with StepIncomplete when the session outlives its timeout', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result} = yield* review({
          respond: () => () => OpencodeTest.hang,
          timeout: '1 second',
        })
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'AgentHost.StepIncomplete', reason: 'timeout'},
        })
      }),
    }))

  test('stops a timed-out session before it returns, so its log holds the interruption', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {cwd} = yield* review({
          respond: () => () => OpencodeTest.hang,
          timeout: '1 second',
        })
        const logs = yield* Subprocess.run({
          cmd: ['bash', '-c', 'cat .operator/agent-sessions/*.jsonl'],
          cwd,
        })
        expect(logs.stdout).toContain('"session.execution.interrupted"')
      }),
    }))

  test('fails with StepIncomplete when the checkout changed during the session', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const respond = script([OpencodeTest.toolCall('call-1', REPORT, VALID)])
        const {result} = yield* review({
          respond: cwd => request => {
            Bun.spawnSync(['touch', `${cwd}/dropped.ts`])
            return respond(request)
          },
        })
        expect(result).toMatchObject({
          _tag: 'Failure',
          failure: {_tag: 'AgentHost.StepIncomplete', reason: 'tree-changed'},
        })
      }),
    }))

  test('runs a session with no checkout in an empty folder of its own', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {result, primary} = yield* review({
          checkout: false,
          respond: () =>
            script([
              OpencodeTest.toolCall('call-1', 'glob', {pattern: '**/*'}),
              OpencodeTest.toolCall('call-2', REPORT, VALID),
            ]),
        })
        expect(result).toMatchObject({_tag: 'Success', success: VALID})
        expect(primary[1]).toContain('No files found')
        expect(primary.join('\n')).not.toContain('a.ts\\n')
      }),
    }))

  test('asks the model for no session title', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {requests} = yield* review({
          respond: () =>
            script([OpencodeTest.toolCall('call-1', REPORT, VALID)]),
        })
        expect(requests.filter(request => !isPrimary(request))).toEqual([])
      }),
    }))

  test('writes the session events to the log folder, redacted', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const secret = 'sk-ant-api03-not-a-real-key-000'
        const {cwd} = yield* review({
          respond: () =>
            script([
              OpencodeTest.toolCall('call-1', REPORT, {
                verdict: 'pass',
                summary: `found ${secret}`,
              }),
            ]),
        })
        const logs = yield* Subprocess.run({
          cmd: ['bash', '-c', 'cat .operator/agent-sessions/*.jsonl'],
          cwd,
        })
        expect(logs.stdout).toContain(REPORT)
        expect(logs.stdout).toContain('[redacted]')
        expect(logs.stdout).not.toContain(secret)
      }),
    }))

  test('redacts an environment secret that the log holds as JSON escaped it', async () => {
    const secret = 'hunter"two\\three\nfour-zz'
    Bun.env.OPERATOR_TEST_PASSWORD = secret
    try {
      await EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const {cwd} = yield* review({
            respond: () =>
              script([
                OpencodeTest.toolCall('call-1', REPORT, {
                  verdict: 'pass',
                  summary: `found ${secret}`,
                }),
              ]),
          })
          const logs = yield* Subprocess.run({
            cmd: ['bash', '-c', 'cat .operator/agent-sessions/*.jsonl'],
            cwd,
          })
          expect(logs.stdout).toContain('found [redacted]')
          expect(logs.stdout).not.toContain('hunter')
          expect(logs.stdout).not.toContain('four-zz')
        }),
      })
    } finally {
      delete Bun.env.OPERATOR_TEST_PASSWORD
    }
  })

  test('restores OPENCODE_TEST_HOME once the host closes', async () => {
    const before = Bun.env.OPENCODE_TEST_HOME
    await EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        yield* review({
          respond: () =>
            script([OpencodeTest.toolCall('call-1', REPORT, VALID)]),
        })
        expect(Option.fromNullishOr(Bun.env.OPENCODE_TEST_HOME)).not.toEqual(
          Option.fromNullishOr(before)
        )
      }),
    })
    expect(Bun.env.OPENCODE_TEST_HOME).toBe(before)
  })
})
