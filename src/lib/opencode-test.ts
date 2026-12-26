import type {OpenCode} from '@opencode/sdk/effect'

import {TestAI, TestLLM} from '@opencode/ai/testing'
import {aiClient} from '@opencode/core/effect/app-node-platform'
import {SdkPlugins} from '@opencode/core/plugin/sdk'
import {OpenCode as Host} from '@opencode/sdk/effect'
import {ServerFetch} from '@opencode/server/fetch'
import {Context, Effect, Layer, Schema} from 'effect'

export interface ModelInput {
  readonly respond: TestLLM.Responder
  readonly claudeAgent?: boolean
  readonly claudeAgentVariant?: string | undefined
}

/**
 * The provider of the model `opencode/agents/*.md` name, and a GPT model, which
 * OpenCode offers `patch` in place of `edit` and `write`, both pointed nowhere,
 * since the fake model answers every request.
 */
const MODELS = {
  anthropic: {
    package: '@opencode/ai/providers/openai-compatible',
    settings: {baseURL: 'https://provider.invalid/v1', apiKey: 'test'},
    models: {'claude-opus-5-5': {variants: [{id: 'medium'}]}},
  },
  openai: {
    package: '@opencode/ai/providers/openai-compatible',
    settings: {baseURL: 'https://provider.invalid/v1', apiKey: 'test'},
    models: {'gpt-5.5': {}},
  },
}

function claudeAgentModels(variant: string) {
  return {
    'claude-agent': {
      package: '@opencode/ai/providers/openai-compatible',
      settings: {baseURL: 'https://provider.invalid/v1', apiKey: 'test'},
      models: {opus: {variants: [{id: variant}]}},
    },
  }
}

interface WithModelsInput {
  readonly options: OpenCode.CreateOptions
  readonly claudeAgentVariant?: string | undefined
}

const ConfigContent = Schema.Record(Schema.String, Schema.Unknown).pipe(
  Schema.fromJsonString
)

/** The options with the fake model's provider added to the host's config. */
const withModels = Effect.fnUntraced(function* (input: WithModelsInput) {
  const {options, claudeAgentVariant} = input
  const content = options.config?.content
  const config =
    content === undefined
      ? {}
      : yield* Schema.decodeEffect(ConfigContent)(content)
  return {
    ...options,
    models: {fetch: false},
    config: {
      ...options.config,
      content: yield* Schema.encodeEffect(ConfigContent)({
        ...config,
        providers:
          claudeAgentVariant === undefined
            ? MODELS
            : {...MODELS, ...claudeAgentModels(claudeAgentVariant)},
      }),
    },
  } satisfies OpenCode.CreateOptions
}, Effect.orDie)

/**
 * A real OpenCode whose model is OpenCode's own `TestLLM`, for tests of the
 * embedded host and the Plugin.
 */
export const OpencodeTest = {
  model: Effect.fnUntraced(function* (input: ModelInput) {
    const services = yield* Layer.build(TestLLM.testLayer())
    const llm = Context.get(services, TestLLM.Test)
    yield* llm.serve(input.respond)
    return {
      requests: llm.requests(),
      create: (options: OpenCode.CreateOptions) =>
        withModels({
          options,
          claudeAgentVariant:
            input.claudeAgentVariant ??
            (input.claudeAgent === true ? 'medium' : undefined),
        }).pipe(
          Effect.flatMap(withFake =>
            // oxlint-disable-next-line typescript/no-deprecated -- replacing the model service is the SDK's own test seam, and only tests reach it
            Host.create(withFake, {
              overrides: [aiClient.replace(TestAI.layer(llm))],
            })
          )
        ),
      server: (options: OpenCode.CreateOptions & {readonly password: string}) =>
        withModels({options}).pipe(
          Effect.flatMap(withFake =>
            Effect.gen(function* () {
              const {handler, context} = yield* ServerFetch.makeWithContext(
                {
                  ...withFake,
                  password: options.password,
                },
                {
                  overrides: [aiClient.replace(TestAI.layer(llm))],
                }
              )
              const plugins = Context.get(context, SdkPlugins.Service)
              yield* Effect.forEach(
                options.plugins ?? [],
                plugin => plugins.register(plugin),
                {concurrency: 1, discard: true}
              )
              return handler
            })
          )
        ),
    }
  }),
  text: TestLLM.text,
  toolCall: TestLLM.toolCall,
  hang: TestLLM.hangAfter(),
}
