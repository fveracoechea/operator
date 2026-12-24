import type {OpenCodeClient} from '@opencode/client/effect'

import {OpenCode} from '@opencode/client/effect'
import {Service} from '@opencode/client/effect/service'
import {Rpc} from '@opencode/plugin/rpc'
import {Context, Effect, Layer, Schedule, Schema} from 'effect'
import {HttpClient, HttpClientRequest} from 'effect/http'

import {EffectOperations} from './effect-operations.ts'

export class OpenCodeServiceUnavailable extends Schema.TaggedError<OpenCodeServiceUnavailable>()(
  'OpenCodeService.Unavailable',
  {reason: Schema.String, cause: Schema.optional(Schema.Defect())}
) {
  override get message() {
    return this.reason
  }
}

const discover = Context.Reference<Effect.Effect<OpenCodeClient | undefined>>(
  'operator/lib/opencode-service/Discover',
  {defaultValue: () => Effect.undefined}
)

const connect = Effect.fnUntraced(function* () {
  const endpoint = yield* Service.discover()
  if (endpoint === undefined) return undefined
  const {url, auth} = endpoint
  const headers = Service.headers(auth === undefined ? {url} : {url, auth})
  // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client requires the HttpClient from its exact Effect pin
  const http = yield* HttpClient.HttpClient
  // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client takes default headers on its supplied HttpClient
  const setHeaders = HttpClientRequest.setHeaders(headers ?? {})
  // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client takes default headers on its supplied HttpClient
  const authenticated = HttpClient.mapRequest(http, setHeaders)
  return yield* OpenCode.make({baseUrl: url}).pipe(
    // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client requires the HttpClient from its exact Effect pin
    Effect.provideService(HttpClient.HttpClient, authenticated)
  )
})

const layer = Layer.effect(
  discover,
  EffectOperations.provide({connect}).pipe(
    Effect.map(operations => operations.connect())
  )
)

const emptyObject = {type: 'object', additionalProperties: false} as const
const workflow = Rpc.define({
  id: 'operator-workflow-v1',
  methods: {
    ready: {
      input: emptyObject,
      output: emptyObject,
      errors: {agents_pending: emptyObject},
    },
    adrReviewGuidance: {
      input: emptyObject,
      output: emptyObject,
      errors: {guidance_unavailable: emptyObject},
    },
  },
  events: {},
})

interface ReadyInput {
  readonly client: OpenCodeClient
  readonly directory: string
}

const ready = Effect.fnUntraced(function* (input: ReadyInput) {
  const {client, directory} = input
  const rpc = client.rpc(workflow)
  const reason = `A compatible Operator plugin did not become ready in ${directory}`
  yield* rpc.ready({}, {location: {directory}}).pipe(
    Effect.mapError(cause => new OpenCodeServiceUnavailable({reason, cause})),
    Effect.retry(Schedule.spaced('200 millis')),
    Effect.timeoutOrElse({
      duration: '10 seconds',
      orElse: () => Effect.fail(new OpenCodeServiceUnavailable({reason})),
    })
  )
})

interface Selection {
  readonly client: OpenCodeClient
  readonly model: {readonly providerID: string; readonly id: string}
}

const select = Effect.fnUntraced(function* (
  directory: string
): Effect.fn.Return<Selection, OpenCodeServiceUnavailable> {
  const discovery = yield* discover
  const client = yield* discovery
  if (client === undefined)
    return yield* new OpenCodeServiceUnavailable({
      reason: 'No running OpenCode service was found',
    })
  yield* ready({client, directory})
  const {data} = yield* client.model.default({location: {directory}}).pipe(
    Effect.mapError(
      cause =>
        new OpenCodeServiceUnavailable({
          reason: 'Could not resolve the OpenCode service default model',
          cause,
        })
    ),
    Effect.repeat({
      until: response => response.data !== undefined,
      schedule: Schedule.spaced('200 millis'),
    }),
    Effect.timeoutOrElse({
      duration: '10 seconds',
      orElse: () =>
        Effect.fail(
          new OpenCodeServiceUnavailable({
            reason:
              'The OpenCode service did not resolve a default model in time',
          })
        ),
    })
  )
  if (data === undefined)
    return yield* new OpenCodeServiceUnavailable({
      reason: 'The OpenCode service has no default model',
    })
  return {client, model: {providerID: data.providerID, id: data.id}}
})

const selected = Context.Reference('operator/lib/opencode-service/Selected', {
  defaultValue: () => Effect.suspend(() => select(process.cwd())),
})

export const OpenCodeService = {
  discover,
  layer,
  ready,
  select,
  selected,
  workflowAgent: 'operator.workflow.agent',
  workflow,
}
