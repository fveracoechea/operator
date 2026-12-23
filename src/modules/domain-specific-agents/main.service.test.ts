import type {ModelRef} from './main.ts'

import {OpenCode} from '@opencode/client/effect'
import {expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'
import {FetchHttpClient} from 'effect/http'

import {EffectTest} from '../../lib/effect-test.ts'
import {OpenCodeService} from '../../lib/opencode-service.ts'
import {DomainSpecificAgents} from './main.ts'

const layer = DomainSpecificAgents.layer({
  agents: [{id: 'comment-sicko', report: Schema.Struct({})}],
})

test('keys a service Step Record on the resolved provider and model', async () =>
  EffectTest.run({
    // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client requires the HttpClient from its exact Effect pin
    layer: Layer.merge(layer, FetchHttpClient.layer),
    effect: Effect.gen(function* () {
      const agents = yield* DomainSpecificAgents
      const client = yield* OpenCode.make({baseUrl: 'http://127.0.0.1:1'})
      function join(model: ModelRef) {
        return agents
          .join({agent: 'comment-sicko'})
          .pipe(
            Effect.provideService(DomainSpecificAgents.Profile, 'local'),
            Effect.provideService(DomainSpecificAgents.ModelSource, 'service'),
            Effect.provideService(
              OpenCodeService.selected,
              Effect.succeed({client, model})
            )
          )
      }
      const selected = yield* join({providerID: 'openai', id: 'gpt-5.5'})
      const otherModel = yield* join({providerID: 'openai', id: 'gpt-5.4'})
      const otherProvider = yield* join({
        providerID: 'openrouter',
        id: 'gpt-5.5',
      })
      expect(otherModel.key.version).not.toBe(selected.key.version)
      expect(otherProvider.key.version).not.toBe(selected.key.version)
    }),
  }))
