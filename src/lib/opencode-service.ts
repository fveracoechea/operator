import {OpenCode} from '@opencode/client'
import {Service} from '@opencode/client/service'
import {Rpc} from '@opencode/plugin/rpc'
import {Context, Effect, Schedule, Schema} from 'effect'

export class OpenCodeServiceUnavailable extends Schema.TaggedError<OpenCodeServiceUnavailable>()(
  'OpenCodeService.Unavailable',
  {reason: Schema.String, cause: Schema.optional(Schema.Defect())}
) {
  override get message() {
    return this.reason
  }
}

const discover = Context.Reference('operator/lib/opencode-service/Discover', {
  defaultValue: () =>
    Effect.tryPromise({
      try: () => Service.discover(),
      catch: cause =>
        new OpenCodeServiceUnavailable({
          reason: 'Service discovery failed',
          cause,
        }),
    }),
})

const emptyObject = {type: 'object', additionalProperties: false} as const
const workflow = Rpc.define({
  id: 'operator-workflow-v1',
  methods: {
    ready: {
      input: emptyObject,
      output: emptyObject,
      errors: {agents_pending: emptyObject},
    },
  },
  events: {},
})

interface ReadyInput {
  readonly client: ReturnType<typeof OpenCode.make>
  readonly directory: string
}

const ready = Effect.fnUntraced(function* (input: ReadyInput) {
  const {client, directory} = input
  const rpc = client.rpc(workflow)
  const reason = `A compatible Operator plugin did not become ready in ${directory}`
  yield* Effect.tryPromise({
    try: signal => rpc.ready({}, {location: {directory}, signal}),
    catch: cause => new OpenCodeServiceUnavailable({reason, cause}),
  }).pipe(
    Effect.retry(Schedule.spaced('200 millis')),
    Effect.timeoutOrElse({
      duration: '10 seconds',
      orElse: () => Effect.fail(new OpenCodeServiceUnavailable({reason})),
    })
  )
})

const select = Effect.fnUntraced(function* (directory: string) {
  const discovery = yield* discover
  const endpoint = yield* discovery
  if (endpoint === undefined)
    return yield* new OpenCodeServiceUnavailable({
      reason: 'No running OpenCode service was found',
    })
  const client = OpenCode.make({
    baseUrl: endpoint.url,
    headers:
      endpoint.auth === undefined
        ? {}
        : Service.headers({
            url: endpoint.url,
            auth: endpoint.auth,
          }),
  })
  yield* ready({client, directory})
  const {data} = yield* Effect.tryPromise({
    try: signal => client.model.default({location: {directory}}, {signal}),
    catch: cause =>
      new OpenCodeServiceUnavailable({
        reason: 'Could not resolve the OpenCode service default model',
        cause,
      }),
  }).pipe(
    Effect.repeat({
      until: response => response.data !== null,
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
  if (data === null)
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
  ready,
  select,
  selected,
  workflowAgent: 'operator.workflow.agent',
  workflow,
}
