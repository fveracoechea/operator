import type {Request, Response} from '../../fixtures/opencode-server.ts'
import type {SessionInfo, SessionMessageInfo} from '@opencode/client'

import {describe, expect, test} from 'bun:test'
import {Effect, Fiber, Schedule} from 'effect'

import {
  JUDGED,
  REPORT,
  offers,
  project,
  systemOf,
} from '../../fixtures/opencode-server.ts'
import {serveWorkflows} from '../../fixtures/opencode-workflow-service.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {OpenCodeService} from '../../lib/opencode-service.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {Subprocess} from '../../lib/subprocess.ts'

const TOOL = 'operator_comment_cleanup'
const TARGET = {_tag: 'Paths', paths: ['a.ts']}
const COMMAND = [
  'workflow',
  'comment-cleanup',
  '--paths',
  'a.ts',
  '--deliver',
  'return',
]
const EXPLORE = 'You are a file search specialist'

function workflowSession(session: SessionInfo) {
  return (
    session.metadata?.[OpenCodeService.workflowAgent] === 'comment-sicko' &&
    session.parentID === undefined
  )
}

function toolCalls(context: readonly SessionMessageInfo[]) {
  return context.flatMap(message =>
    message.type === 'assistant'
      ? message.content.filter(part => part.type === 'tool')
      : []
  )
}

function script(request: Request): Response {
  const turn = request.messages.filter(
    message => message.role === 'tool'
  ).length
  if (systemOf(request).includes(EXPLORE))
    return OpencodeTest.text('Found a.ts.', 'explored')
  if (offers(request, REPORT)) {
    switch (turn) {
      case 0:
        return OpencodeTest.toolCall('explore', 'subagent', {
          agent: 'explore',
          description: 'Inspect a.ts',
          prompt: 'Find a.ts.',
        })
      case 1:
        return OpencodeTest.toolCall('invalid', REPORT, {
          deletions: 'not an array',
        })
      case 2:
        return OpencodeTest.toolCall('valid', REPORT, JUDGED)
      default:
        return OpencodeTest.text('No deletions.', 'reported')
    }
  }
  return offers(request, TOOL) && turn === 0
    ? OpencodeTest.toolCall('cleanup', TOOL, {target: TARGET})
    : OpencodeTest.text('Done.', 'done')
}

describe('local Workflow sessions on the OpenCode service', () => {
  test.each(['CLI', 'OpenCode tool'] as const)(
    '%s uses the signed-in default, scopes tools and saves a typed report',
    async entry =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const cwd = yield* project()
          const {cli, client, requests} = yield* serveWorkflows({
            respond: script,
          })
          if (entry === 'CLI') {
            const run = yield* Subprocess.run({cmd: [...cli, ...COMMAND], cwd})
            expect(run.stderr).not.toContain('ERROR')
            expect(run.exitCode).toBe(0)
          } else {
            const session = yield* Effect.promise(async () =>
              client.session.create({location: {directory: cwd}})
            )
            yield* Effect.promise(async () =>
              client.session.prompt({
                sessionID: session.id,
                text: 'Clean up a.ts.',
              })
            )
            yield* Effect.promise(async () =>
              client.experimental.session.wait({sessionID: session.id})
            )
            const context = yield* Effect.promise(async () =>
              client.session.context({sessionID: session.id})
            )
            const calls = toolCalls(context).filter(call => call.name === TOOL)
            expect(calls.map(call => call.state.status)).toEqual(['completed'])
          }
          const {data} = yield* Effect.promise(async () =>
            client.session.list()
          )
          const agent = data.find(session => workflowSession(session))
          expect(agent?.model).toMatchObject({
            providerID: 'openai',
            id: 'gpt-5.5',
          })
          const context = yield* Effect.promise(async () =>
            client.session.context({sessionID: agent?.id ?? ''})
          )
          const reports = toolCalls(context).filter(
            report => report.name === REPORT
          )
          expect(reports.map(report => report.state.status)).toEqual([
            'error',
            'completed',
          ])
          expect(reports[1]?.state).toMatchObject({input: JUDGED})
          const seen = yield* requests
          const root = seen.find(request => offers(request, REPORT))
          const child = seen.find(request =>
            systemOf(request).includes(EXPLORE)
          )
          expect(root?.tools.map(tool => tool.name)).not.toContain(TOOL)
          expect(child?.tools.map(tool => tool.name)).toContain('read')
          expect(child?.tools.map(tool => tool.name)).not.toContain(REPORT)
          expect(child?.tools.map(tool => tool.name)).not.toContain(TOOL)
          const runs = yield* Files.entries(`${cwd}/.operator/runs`)
          expect(runs).toHaveLength(1)
          const folder = `${cwd}/.operator/runs/${runs[0]?.name ?? ''}`
          const result = yield* Files.exists(`${folder}/result.json`)
          const patch = yield* Files.exists(`${folder}/patch.diff`)
          const log = yield* Files.exists(
            `${cwd}/.operator/agent-sessions/${agent?.id ?? ''}.jsonl`
          )
          expect({result, patch, log}).toEqual({
            result: true,
            patch: true,
            log: true,
          })
        }),
      })
  )

  test('does not prompt or start a replacement host when the plugin is absent', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const cwd = yield* project()
        const {cli, client, requests} = yield* serveWorkflows({
          loadPlugin: false,
          respond: () => OpencodeTest.text('Done.', 'done'),
        })
        const run = yield* Subprocess.run({cmd: [...cli, ...COMMAND], cwd})
        expect(run.exitCode).not.toBe(0)
        expect(run.stderr).toContain(
          'A compatible Operator plugin did not become ready'
        )
        const {data} = yield* Effect.promise(async () => client.session.list())
        const seen = yield* requests
        expect(data).toEqual([])
        expect(seen).toEqual([])
      }),
    }))

  test.each(['CLI', 'OpenCode tool'] as const)(
    'interrupting the %s stops its running service session and child',
    async entry =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const cwd = yield* project()
          const {cli, client} = yield* serveWorkflows({
            respond: request => {
              const child = systemOf(request).includes(EXPLORE)
              const delegated =
                offers(request, REPORT) &&
                request.messages.some(message => message.role === 'tool')
              return child || delegated ? OpencodeTest.hang : script(request)
            },
          })
          const startCli = Effect.forkScoped(
            Subprocess.run({cmd: [...cli, ...COMMAND], cwd})
          ).pipe(Effect.map(run => ({stop: Fiber.interrupt(run)})))
          const startTool = Effect.gen(function* () {
            const session = yield* Effect.promise(async () =>
              client.session.create({location: {directory: cwd}})
            )
            const target = {sessionID: session.id}
            yield* Effect.promise(async () =>
              client.session.prompt({...target, text: 'Clean up a.ts.'})
            )
            return {
              stop: Effect.promise(async () => {
                await client.session.interrupt(target)
                await client.experimental.session.wait(target)
              }),
            }
          })
          const {stop} = yield* entry === 'CLI' ? startCli : startTool
          const running = yield* Effect.promise(async () => {
            const active = await client.session.active()
            const {data} = await client.session.list()
            const root = data.find(
              session =>
                workflowSession(session) && active[session.id] !== undefined
            )
            if (root === undefined) return undefined
            const children = await client.session.list({parentID: root.id})
            const child = children.data.find(
              session => active[session.id] !== undefined
            )
            return child === undefined ? undefined : {root, child}
          }).pipe(
            Effect.repeat({
              until: session => session !== undefined,
              schedule: Schedule.spaced('25 millis'),
            }),
            Effect.timeout('10 seconds')
          )
          expect(running).toBeDefined()
          yield* stop
          const stopped = yield* Effect.promise(async () =>
            Promise.all([
              client.session.get({sessionID: running?.root.id ?? ''}),
              client.session.get({sessionID: running?.child.id ?? ''}),
            ])
          )
          expect(stopped.map(session => session.outcome)).toEqual([
            'interrupted',
            'interrupted',
          ])
        }),
      })
  )
})
