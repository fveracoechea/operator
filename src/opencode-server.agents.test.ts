import {PluginPromise} from '@opencode/core/plugin/promise'
import {AbsolutePath, Agent, Location} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Logger} from 'effect'

import {run, scripted, shell, verdicts} from './fixtures/opencode-calls.ts'
import {
  offers,
  project,
  serve,
  systemOf,
  textOf,
} from './fixtures/opencode-server.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'
import {OpencodeTest} from './lib/opencode-test.ts'
import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {operatorPlugin} from './opencode-server.ts'

test('the direct ADR critic sends trusted guidance and omits project instruction updates', async () =>
  EffectTest.runLive({
    effect: Effect.gen(function* () {
      const directory = yield* project()
      const destination = `${directory}/packages/widget`
      const sentinel = 'Project style reminder: prefer the name sample-widget.'
      yield* Files.writeText({
        path: `${destination}/AGENTS.md`,
        text: `# Project notes\n\n${sentinel}\n`,
      })
      const {opencode, requests} = yield* serve({
        directory,
        projectConfig: true,
        respond: () => OpencodeTest.text('Reviewed.', 'reviewed'),
      })
      const {id: sessionID} = yield* opencode.sessions.create({
        location: Location.Ref.make({directory: AbsolutePath.make(directory)}),
        agent: Agent.ID.make('adr-critic'),
        title: 'ADR review',
      })
      yield* opencode.sessions.prompt({sessionID, text: 'Review the ADR.'})
      yield* opencode.experimental.session.wait({sessionID})
      yield* opencode.sessions.move({
        sessionID,
        directory: AbsolutePath.make(destination),
      })
      yield* opencode.sessions.prompt({
        sessionID,
        text: 'Review the ADR again.',
      })
      yield* opencode.experimental.session.wait({sessionID})
      const context = yield* opencode.sessions.context({sessionID})
      const update = context.find(
        message =>
          message.type === 'system' &&
          message.metadata?.notice === 'instructions' &&
          message.text.includes(sentinel)
      )
      expect(update).toBeDefined()
      const seen = yield* requests
      const review = seen.findLast(request =>
        offers(request, 'adr_critic_report')
      )
      expect(review).toBeDefined()
      if (review === undefined) return
      expect(systemOf(review)).toContain("Operator's ADR guide")
      expect(systemOf(review)).toContain('# Domain Modeling')
      const serialized = yield* textOf(review)
      expect(serialized).toContain('Review the ADR again.')
      expect(serialized.includes(sentinel)).toBe(false)
    }),
  }))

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
