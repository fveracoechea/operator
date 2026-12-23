import type {
  JoinedAgent,
  PermissionRule,
} from '../domain-specific-agents/main.ts'
import type {AgentSession} from './session.ts'
import type {OpenCodeClient, Session} from '@opencode/client/effect'

import {
  AbsolutePath,
  Agent,
  Location,
  Model,
  Provider,
} from '@opencode/client/effect'
import {Effect, Stream} from 'effect'

import {OpenCodeService} from '../../lib/opencode-service.ts'
import {Adr} from '../adr/main.ts'
import {HostFailed, hostError, hostFailed} from './errors.ts'

interface ServiceSessionInput {
  readonly directory: string
  readonly joined: JoinedAgent
  readonly permissions: readonly PermissionRule[]
}

interface StopTreeInput {
  readonly client: OpenCodeClient
  readonly sessionID: Session.ID
}

const stopTree = Effect.fnUntraced(function* (
  input: StopTreeInput
): Effect.fn.Return<void, HostFailed> {
  const {client, sessionID} = input
  yield* client.session
    .interrupt({sessionID, resume: false})
    .pipe(hostFailed('interrupt the session'))
  yield* client.experimental.session
    .wait({sessionID})
    .pipe(hostFailed('wait for the interrupted session'))
  let cursor: Session.ListCursor | undefined
  do {
    const page = yield* client.session
      .list({parentID: sessionID, cursor})
      .pipe(hostFailed('list child sessions'))
    yield* Effect.forEach(
      page.data,
      child => stopTree({client, sessionID: child.id}),
      {
        concurrency: 4,
        discard: true,
      }
    )
    cursor = page.cursor.next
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
  const location = Location.Ref.make({
    directory: AbsolutePath.make(input.directory),
  })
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
  if (agent.id === Adr.critic.id) {
    const operation = 'check trusted ADR review guidance in the Operator plugin'
    yield* client
      .rpc(OpenCodeService.workflow)
      .adrReviewGuidance({}, {location})
      .pipe(
        Effect.mapError(
          cause =>
            new HostFailed({
              operation,
              reason:
                'type' in cause && cause.type === 'guidance_unavailable'
                  ? cause.message
                  : 'Install a matching pinned Operator release in the OpenCode service, then rerun the review.',
              cause,
            })
        )
      )
  }
  const {providerID, id, variant} = agent.model
  const {id: sessionID} = yield* client.session
    .create({
      location,
      agent: Agent.ID.make(agent.id),
      model: {
        providerID: Provider.ID.make(providerID),
        id: Model.ID.make(id),
        ...(variant === undefined
          ? {}
          : {variant: Model.VariantID.make(variant)}),
      },
      permissions: input.permissions,
      title: agent.id,
      metadata: {[OpenCodeService.workflowAgent]: agent.id},
    })
    .pipe(hostFailed('create a session'))
  const session = {sessionID}
  return {
    id: sessionID,
    prompt: text =>
      client.session
        .prompt({...session, text})
        .pipe(
          Effect.interruptible,
          Effect.timeout('10 seconds'),
          hostFailed('prompt'),
          Effect.uninterruptible
        ),
    wait: client.experimental.session.wait(session).pipe(hostFailed('wait')),
    stop: stopTree({client, sessionID}),
    context: client.session
      .context(session)
      .pipe(hostFailed('read the session')),
    log: client.experimental.session.log({...session, follow: false}).pipe(
      Stream.mapError(hostError('read the session log')),
      Stream.interruptWhen(
        Effect.sleep('10 seconds').pipe(
          Effect.andThen(
            Effect.fail(
              new HostFailed({
                operation: 'read the session log',
                reason: 'Timed out reading the session log',
              })
            )
          )
        )
      )
    ),
  } satisfies AgentSession
})
