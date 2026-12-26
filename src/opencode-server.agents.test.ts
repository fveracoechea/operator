import {PluginPromise} from '@opencode/core/plugin/promise'
import {AbsolutePath, Agent, Location} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {ConfigProvider, Effect, Layer, Logger, Schedule} from 'effect'

import {
  GPT,
  reasons,
  run,
  scripted,
  shell,
  verdicts,
} from './fixtures/opencode-calls.ts'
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

describe('direct reviewer subagent model selection', () => {
  test.each([
    {
      missing: 'model',
      claudeAgentVariant: undefined,
      recovery: 'opencode auth login claude-agent',
    },
    {
      missing: 'variant',
      claudeAgentVariant: 'high',
      recovery: 'available model and variant',
    },
  ])(
    'explains an unavailable subscription $missing and honors a launch model override',
    async ({claudeAgentVariant, recovery}) =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const directory = yield* project()
          const script = scripted()
          const {opencode, requests} = yield* serve({
            directory,
            environment: {OPERATOR_MODEL_SOURCE: 'subscription'},
            model: GPT,
            claudeAgentVariant,
            respond: script.respond,
          })
          const input = {
            agent: 'architecture-reviewer',
            description: 'Review the architecture',
            prompt: 'Review the proposed change.',
          }
          const {outcomes} = yield* run({
            directory,
            opencode,
            script,
            calls: [
              {tool: 'subagent', input},
              {tool: 'subagent', input: {...input, model: GPT}},
            ],
          })
          expect(reasons(outcomes)).toContain('claude-agent/opus#medium')
          expect(reasons(outcomes)).toContain(
            'OPERATOR_MODEL_SOURCE=subscription'
          )
          expect(reasons(outcomes)).toContain(recovery)
          expect(verdicts(outcomes)).toEqual(['failed', 'ran'])
          const seen = yield* requests.pipe(
            Effect.repeat({
              until: entries =>
                entries.some(request => offers(request, 'architecture_report')),
              schedule: Schedule.spaced('50 millis'),
            }),
            Effect.timeout('10 seconds'),
            Effect.orDie
          )
          expect(
            seen.find(request => offers(request, 'architecture_report'))?.model
          ).toMatchObject({provider: 'openai', id: 'gpt-5.5'})
        }),
      })
  )

  test.each([
    {source: 'service', model: {provider: 'openai', id: 'gpt-5.5'}},
    {source: 'api-key', model: {provider: 'anthropic', id: 'claude-opus-5-5'}},
    {source: 'subscription', model: {provider: 'claude-agent', id: 'opus'}},
  ])(
    'launches both named reviewers with the $source Model Source',
    async ({source, model}) =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const directory = yield* project()
          const script = scripted()
          const reviewers = [
            {agent: 'architecture-reviewer', report: 'architecture_report'},
            {agent: 'correctness-reviewer', report: 'correctness_report'},
          ]
          const {opencode, requests} = yield* serve({
            directory,
            environment:
              source === 'service' ? {} : {OPERATOR_MODEL_SOURCE: source},
            model: GPT,
            claudeAgentVariant:
              source === 'subscription' ? 'medium' : undefined,
            respond: request => {
              const reviewer = reviewers.find(({report}) =>
                offers(request, report)
              )
              return reviewer === undefined
                ? script.respond(request)
                : OpencodeTest.text(
                    `Finished ${reviewer.agent}.`,
                    reviewer.agent
                  )
            },
          })
          const {sessionID, outcomes} = yield* run({
            directory,
            opencode,
            script,
            calls: reviewers.map(({agent}) => ({
              tool: 'subagent',
              input: {
                agent,
                description: `Launch ${agent}`,
                prompt: 'Review the change.',
              },
            })),
          })
          expect(verdicts(outcomes)).toEqual(['ran', 'ran'])
          yield* opencode.sessions.context({sessionID}).pipe(
            Effect.repeat({
              until: messages =>
                reviewers.every(({agent}) =>
                  messages.some(
                    message =>
                      'text' in message &&
                      message.text.includes(`Finished ${agent}.`)
                  )
                ),
              schedule: Schedule.spaced('50 millis'),
            }),
            Effect.timeout('10 seconds'),
            Effect.orDie
          )
          const seen = yield* requests
          for (const {report} of reviewers)
            expect(
              seen.find(request => offers(request, report))?.model
            ).toMatchObject(model)
        }),
      })
  )
})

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
