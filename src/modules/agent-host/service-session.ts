import type {
  JoinedAgent,
  PermissionRule,
} from '../domain-specific-agents/main.ts'
import type {AgentSession} from './session.ts'
import type {OpenCode} from '@opencode/client'

import {Effect, Stream} from 'effect'

import {OpenCodeService} from '../../lib/opencode-service.ts'
import {HostFailed, hostError} from './errors.ts'

type Client = ReturnType<typeof OpenCode.make>

interface ServiceSessionInput {
  readonly directory: string
  readonly joined: JoinedAgent
  readonly permissions: readonly PermissionRule[]
}

function request<A>(
  operation: string,
  call: (signal: AbortSignal) => Promise<A>
) {
  return Effect.tryPromise({try: call, catch: hostError(operation)})
}

const stopTree = Effect.fnUntraced(function* (
  client: Client,
  sessionID: string
): Effect.fn.Return<void, HostFailed> {
  yield* request('interrupt the session', signal =>
    client.session.interrupt({sessionID, resume: false}, {signal})
  )
  yield* request('wait for the interrupted session', signal =>
    client.experimental.session.wait({sessionID}, {signal})
  )
  let cursor: string | undefined
  do {
    const query = {parentID: sessionID, cursor}
    const page = yield* request('list child sessions', signal =>
      client.session.list(query, {signal})
    )
    yield* Effect.forEach(page.data, child => stopTree(client, child.id), {
      concurrency: 4,
      discard: true,
    })
    cursor = page.cursor.next ?? undefined
  } while (cursor !== undefined)
})

export const serviceSession = Effect.fnUntraced(function* (
  input: ServiceSessionInput
) {
  const selected = yield* OpenCodeService.selected
  const {client} = yield* selected.pipe(
    Effect.mapError(
      error =>
        new HostFailed({
          operation: 'connect to the service',
          reason: error.reason,
          cause: error.cause,
        })
    )
  )
  const {agent} = input.joined
  const location = {directory: input.directory}
  yield* OpenCodeService.ready({client, directory: input.directory}).pipe(
    Effect.mapError(
      error =>
        new HostFailed({
          operation: 'check the Operator workflow plugin',
          reason: error.reason,
          cause: error.cause,
        })
    )
  )
  const {id: sessionID} = yield* request('create a session', signal =>
    client.session.create(
      {
        location,
        agent: agent.id,
        model: agent.model,
        permissions: input.permissions,
        title: agent.id,
        metadata: {[OpenCodeService.workflowAgent]: agent.id},
      },
      {signal}
    )
  )
  const session = {sessionID}
  return {
    id: sessionID,
    prompt: text =>
      request('prompt', () =>
        client.session.prompt(
          {...session, text},
          {signal: AbortSignal.timeout(10_000)}
        )
      ).pipe(Effect.uninterruptible),
    wait: request('wait', signal =>
      client.experimental.session.wait(session, {signal})
    ),
    stop: stopTree(client, sessionID),
    context: request('read the session', signal =>
      client.session.context(session, {signal})
    ),
    log: Stream.suspend(() =>
      Stream.fromAsyncIterable(
        client.experimental.session.log(
          {...session, follow: false},
          {signal: AbortSignal.timeout(10_000)}
        ),
        hostError('read the session log')
      )
    ),
  } satisfies AgentSession
})
