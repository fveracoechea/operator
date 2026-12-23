import type {TestLLM} from '@opencode/ai/testing'

import {OpenCode} from '@opencode/client'
import {Service} from '@opencode/client/service'
import {PluginPromise} from '@opencode/core/plugin/promise'
import {Effect, Layer, Schema} from 'effect'

import {Files} from '../lib/files.ts'
import {OpencodeTest} from '../lib/opencode-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {operatorPlugin} from '../opencode-server.ts'

const PASSWORD = 'test-service-password'
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json))

interface ServiceInput {
  readonly respond: TestLLM.Responder
  readonly loadPlugin?: boolean
  readonly plugin?: typeof operatorPlugin
  readonly command?: readonly string[]
}

export const serveWorkflows = Effect.fnUntraced(function* (
  input: ServiceInput
) {
  const state = yield* Files.tempFolder
  const config = yield* Files.tempFolder
  const cli = [
    'env',
    '-u',
    'OPERATOR_MODEL_SOURCE',
    `XDG_STATE_HOME=${state}`,
    ...(input.command ?? ['bun', `${PackageRoot.path}/src/cli.ts`]),
  ]
  const plugin = (input.plugin ?? operatorPlugin)({
    layer: Layer.succeed(Workflow.Cli, cli),
  })
  const model = yield* OpencodeTest.model({respond: input.respond})
  const handler = yield* model.server({
    app: {version: '2.5.1'},
    password: PASSWORD,
    database: {path: ':memory:'},
    config: {
      directory: config,
      project: false,
      claude: false,
      content: '{"model":"openai/gpt-5.5"}',
    },
    instructions: {claude: false},
    fs: {filewatcher: false},
    events: {persist: true},
    plugins:
      input.loadPlugin === false
        ? []
        : [
            PluginPromise.fromPromise({
              id: plugin.id,
              setup: context => plugin.setup(context),
            }),
          ],
  })
  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: request => handler(request),
      })
    ),
    listener => Effect.promise(() => listener.stop(true))
  )
  const baseUrl = server.url.href
  yield* Files.writeText({
    path: `${state}/opencode/service.json`,
    text: yield* encodeJson({
      url: baseUrl,
      pid: process.pid,
      version: '2.5.1',
      password: PASSWORD,
    }).pipe(Effect.orDie),
  })
  const auth = {
    type: 'basic',
    username: 'opencode',
    password: PASSWORD,
  } as const
  return {
    cli,
    client: OpenCode.make({
      baseUrl,
      headers: Service.headers({url: baseUrl, auth}),
    }),
    requests: model.requests,
  }
})
