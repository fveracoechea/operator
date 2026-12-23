import {PluginPromise} from '@opencode/core/plugin/promise'
import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Logger} from 'effect'

import {run, scripted, shell, verdicts} from './fixtures/opencode-calls.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'
import {OpencodeTest} from './lib/opencode-test.ts'
import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {operatorPlugin} from './opencode-server.ts'

describe('the Plugin, when its agents cannot register', () => {
  test('the Policies still apply', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* Files.tempFolder
        const config = yield* Files.tempFolder
        const script = scripted()
        const logged: string[] = []
        const logger = Logger.make(({message}) => {
          logged.push(String(message))
        })
        const plugin = operatorPlugin({
          layer: Layer.mergeAll(
            Logger.layer([logger]),
            Layer.mock(DomainSpecificAgents, {
              list: Effect.die(new Error('a bad agent file')),
            })
          ),
        })
        const model = yield* OpencodeTest.model({respond: script.respond})
        const opencode = yield* model.create({
          config: {
            directory: config,
            project: false,
            claude: false,
            content: '{"model": "anthropic/claude-opus-5-5#medium"}',
          },
          instructions: {claude: false},
          fs: {filewatcher: false},
          plugins: [
            PluginPromise.fromPromise({
              id: plugin.id,
              setup: async context => plugin.setup(context),
            }),
          ],
        })
        const ran = yield* run({
          opencode,
          directory,
          script,
          calls: [shell('npm --version')],
        })
        expect(verdicts(ran.outcomes)).toEqual(['failed'])
        expect(logged.join('\n')).toContain(
          'operator: agents: could not register, and the Policies stay on'
        )
      }),
    }))

  test('a OPERATOR_MODEL_SOURCE that is no Model Source registers no agent, and the Policies still apply', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* Files.tempFolder
        const config = yield* Files.tempFolder
        const script = scripted()
        const logged: string[] = []
        const logger = Logger.make(({message}) => {
          logged.push(String(message))
        })
        const plugin = operatorPlugin({
          layer: Layer.mergeAll(
            Logger.layer([logger]),
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({OPERATOR_MODEL_SOURCE: 'apikey'})
            )
          ),
        })
        const model = yield* OpencodeTest.model({respond: script.respond})
        const opencode = yield* model.create({
          config: {
            directory: config,
            project: false,
            claude: false,
            content: '{"model": "anthropic/claude-opus-5-5#medium"}',
          },
          instructions: {claude: false},
          fs: {filewatcher: false},
          plugins: [
            PluginPromise.fromPromise({
              id: plugin.id,
              setup: async context => plugin.setup(context),
            }),
          ],
        })
        const ran = yield* run({
          opencode,
          directory,
          script,
          calls: [shell('npm --version')],
        })
        expect(verdicts(ran.outcomes)).toEqual(['failed'])
        expect(logged.join('\n')).toContain(
          'operator: agents: could not register, and the Policies stay on'
        )
      }),
    }))
})
