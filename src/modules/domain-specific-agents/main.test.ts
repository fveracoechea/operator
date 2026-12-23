import {OpenCode} from '@opencode/client'
import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {OpenCodeService} from '../../lib/opencode-service.ts'
import {DomainSpecificAgents, Profile} from './main.ts'

const Report = Schema.Struct({verdict: Schema.Literals(['pass', 'fail'])})

const REVIEWER = `---
description: Reviews one file.
mode: all
model: anthropic/claude-opus-5-5#medium
report: reviewer_report
skills: [no-comments]
steps: 12
permission:
  read:
    '*.env': deny
---

You review one file.
`

interface AgentsInput {
  readonly files: Readonly<Record<string, string>>
}

/** A folder of agent files, as `opencode/agents/` holds them. */
const agentsFolder = Effect.fn('DomainSpecificAgentsTest.agentsFolder')(
  function* (input: AgentsInput) {
    const directory = yield* Files.tempFolder
    for (const [id, text] of Object.entries(input.files))
      yield* Files.writeText({path: `${directory}/${id}.md`, text})
    return directory
  }
)

const layer = DomainSpecificAgents.layer({
  agents: [
    {id: 'reviewer', report: Report},
    {id: 'missing', report: Report},
  ],
})

interface JoinInput {
  readonly agent: string
  readonly directory: string
}

const joinIn = Effect.fn('DomainSpecificAgentsTest.joinIn')(function* (
  input: JoinInput
) {
  const {agent, directory} = input
  const agents = yield* DomainSpecificAgents
  return yield* agents
    .join({agent})
    .pipe(Effect.provideService(DomainSpecificAgents.Directory, directory))
})

/** Joins the `reviewer` agent file under the Profile that is set. */
const joinReviewer = Effect.fn('DomainSpecificAgentsTest.joinReviewer')(
  function* () {
    const directory = yield* agentsFolder({files: {reviewer: REVIEWER}})
    return yield* joinIn({agent: 'reviewer', directory})
  }
)

describe('Profile', () => {
  test('ci denies every tool first, then allows only reading the checkout', () => {
    expect(Object.entries(Profile.ci.permission)).toEqual([
      ['*', 'deny'],
      ['read', 'allow'],
      ['grep', 'allow'],
      ['glob', 'allow'],
      ['external_directory', 'deny'],
      ['bash', 'deny'],
      ['edit', 'deny'],
      ['webfetch', 'deny'],
      ['websearch', 'deny'],
      ['task', 'deny'],
    ])
    expect(Profile.ci.permission.bash).toBe('deny')
    expect(Profile.ci.permission.webfetch).toBe('deny')
  })

  test('local edits only the scratch folder and starts only the explore subagent', () => {
    expect(Object.keys(Profile.local.permission)[0]).toBe('*')
    expect(Profile.local.permission['*']).toBe('deny')
    expect(Profile.local.permission.edit).toEqual({
      '*': 'deny',
      [Profile.scratch]: 'allow',
    })
    expect(Profile.local.permission.task).toEqual({
      '*': 'deny',
      explore: 'allow',
    })
    expect(Profile.local.permission.webfetch).toBe('allow')
  })

  test('local runs read-only gh, denying its write flags after the allow', () => {
    const {bash} = Profile.local.permission
    if (bash === undefined || typeof bash === 'string')
      throw new TypeError('bash has no rules')
    const rules = Object.entries(bash)
    const allow = rules.findIndex(([command]) => command === 'gh api *')
    const writes = rules
      .filter(([command]) => command.startsWith('gh api *-'))
      .map(([command, effect]) => ({command, effect}))
    expect(rules[0]).toEqual(['*', 'deny'])
    expect(allow).toBeGreaterThan(0)
    expect(writes.map(({effect}) => effect)).toEqual(writes.map(() => 'deny'))
    expect(writes.map(({command}) => command)).toEqual([
      'gh api *-X*',
      'gh api *--method*',
      'gh api *-f *',
      'gh api *-F *',
      'gh api *--field*',
      'gh api *--raw-field*',
      'gh api *--input*',
    ])
    expect(
      rules.findIndex(([command]) => command === 'gh api *-X*')
    ).toBeGreaterThan(allow)
    expect(bash['gh pr merge*']).toBeUndefined()
  })
})

describe('DomainSpecificAgents.join', () => {
  test('keys a service Step Record on the resolved provider and model', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const client = OpenCode.make({baseUrl: 'http://127.0.0.1:1'})
        function join(providerID: string, id: string) {
          return joinReviewer().pipe(
            Effect.provideService(DomainSpecificAgents.Profile, 'local'),
            Effect.provideService(DomainSpecificAgents.ModelSource, 'service'),
            Effect.provideService(
              OpenCodeService.selected,
              Effect.succeed({client, model: {providerID, id}})
            )
          )
        }
        const selected = yield* join('openai', 'gpt-5.5')
        const otherModel = yield* join('openai', 'gpt-5.4')
        const otherProvider = yield* join('openrouter', 'gpt-5.5')
        expect(otherModel.key.version).not.toBe(selected.key.version)
        expect(otherProvider.key.version).not.toBe(selected.key.version)
      }),
    }))

  test('defaults to the ci Profile', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer()
        expect(joined.profile.name).toBe('ci')
        expect(joined.key).toMatchObject({agent: 'reviewer', profile: 'ci'})
      }),
    }))

  test("puts the Profile's rules after the agent's, then the report tool and the agent's skills", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer()
        expect(joined.rules).toEqual([
          {action: 'read', resource: '*.env', effect: 'deny'},
          {action: '*', resource: '*', effect: 'deny'},
          {action: 'read', resource: '*', effect: 'allow'},
          {action: 'grep', resource: '*', effect: 'allow'},
          {action: 'glob', resource: '*', effect: 'allow'},
          {action: 'external_directory', resource: '*', effect: 'deny'},
          {action: 'shell', resource: '*', effect: 'deny'},
          {action: 'edit', resource: '*', effect: 'deny'},
          {action: 'webfetch', resource: '*', effect: 'deny'},
          {action: 'websearch', resource: '*', effect: 'deny'},
          {action: 'subagent', resource: '*', effect: 'deny'},
          {action: 'reviewer_report', resource: '*', effect: 'allow'},
          {action: 'skill', resource: 'no-comments', effect: 'allow'},
        ])
      }),
    }))

  test('lists the tools a ci session may see: reading, the report tool and skills', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer()
        expect(joined.tools.toSorted()).toEqual([
          'glob',
          'grep',
          'read',
          'reviewer_report',
          'skill',
        ])
      }),
    }))

  test('reads the description, model, steps and prompt from the agent file', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer()
        expect(joined.agent).toMatchObject({
          id: 'reviewer',
          description: 'Reviews one file.',
          mode: 'all',
          model: {
            providerID: 'anthropic',
            id: 'claude-opus-5-5',
            variant: 'medium',
          },
          steps: 12,
          skills: ['no-comments'],
          prompt: 'You review one file.',
        })
        expect(joined.agent.report.name).toBe('reviewer_report')
        expect(joined.agent.report.schema).toBe(Report)
        expect(joined.prompt).toBe(Profile.ci.prompt)
      }),
    }))

  test('keys a local join apart from a ci join of the same agent', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const ci = yield* joinReviewer()
        const local = yield* joinReviewer().pipe(
          Effect.provideService(DomainSpecificAgents.Profile, 'local')
        )
        expect(local.profile.name).toBe('local')
        expect(local.key.profile).toBe('local')
        expect(local.key.version).not.toBe(ci.key.version)
        expect(local.tools).toContain('webfetch')
        expect(local.rules.at(-2)).toEqual({
          action: 'reviewer_report',
          resource: '*',
          effect: 'allow',
        })
      }),
    }))

  test('keys an edited agent file apart from the original', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const original = yield* joinReviewer()
        const directory = yield* agentsFolder({
          files: {reviewer: REVIEWER.replace('one file', 'two files')},
        })
        const edited = yield* joinIn({agent: 'reviewer', directory})
        expect(edited.key.version).not.toBe(original.key.version)
      }),
    }))

  test("keeps the agent file's model on the API key, the default", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer().pipe(
          Effect.provideService(DomainSpecificAgents.Profile, 'local')
        )
        expect(joined.agent.model).toEqual({
          providerID: 'anthropic',
          id: 'claude-opus-5-5',
          variant: 'medium',
        })
      }),
    }))

  test('runs an Anthropic model on a subscription as its Claude family through Claude Agent, keeping the variant', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const joined = yield* joinReviewer().pipe(
          Effect.provideService(
            DomainSpecificAgents.ModelSource,
            'subscription'
          )
        )
        expect(joined.agent.model).toEqual({
          providerID: 'claude-agent',
          id: 'opus',
          variant: 'medium',
        })
      }),
    }))

  test('runs sonnet and haiku on a subscription as their families too', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const ids = yield* Effect.forEach(
          ['claude-sonnet-5', 'claude-haiku-4-5-20251001'],
          id =>
            Effect.gen(function* () {
              const directory = yield* agentsFolder({
                files: {
                  reviewer: REVIEWER.replace(
                    'anthropic/claude-opus-5-5#medium',
                    `anthropic/${id}`
                  ),
                },
              })
              const joined = yield* joinIn({agent: 'reviewer', directory}).pipe(
                Effect.provideService(
                  DomainSpecificAgents.ModelSource,
                  'subscription'
                )
              )
              return joined.agent.model.id
            }),
          {concurrency: 1}
        )
        expect(ids).toEqual(['sonnet', 'haiku'])
      }),
    }))

  test('fails on a subscription for an Anthropic model with no Claude family', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const directory = yield* agentsFolder({
          files: {
            reviewer: REVIEWER.replace(
              'anthropic/claude-opus-5-5#medium',
              'anthropic/claude-instant-1'
            ),
          },
        })
        const error = yield* joinIn({agent: 'reviewer', directory}).pipe(
          Effect.provideService(
            DomainSpecificAgents.ModelSource,
            'subscription'
          ),
          Effect.flip
        )
        expect(error).toMatchObject({
          _tag: 'DomainSpecificAgents.AgentFileInvalid',
          agent: 'reviewer',
        })
        expect(String(error)).toContain('anthropic/claude-instant-1')
      }),
    }))

  test('keeps a model of another provider on a subscription', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const directory = yield* agentsFolder({
          files: {
            reviewer: REVIEWER.replace(
              'anthropic/claude-opus-5-5#medium',
              'openai/gpt-5.5'
            ),
          },
        })
        const joined = yield* joinIn({agent: 'reviewer', directory}).pipe(
          Effect.provideService(
            DomainSpecificAgents.ModelSource,
            'subscription'
          )
        )
        expect(joined.agent.model).toEqual({
          providerID: 'openai',
          id: 'gpt-5.5',
        })
      }),
    }))

  test('keys a subscription join apart from an API key join', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const apiKey = yield* joinReviewer()
        const subscription = yield* joinReviewer().pipe(
          Effect.provideService(
            DomainSpecificAgents.ModelSource,
            'subscription'
          )
        )
        expect(subscription.key.version).not.toBe(apiKey.key.version)
      }),
    }))

  test('fails on an agent the Layer was not given', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const directory = yield* agentsFolder({files: {reviewer: REVIEWER}})
        const error = yield* joinIn({agent: 'stranger', directory}).pipe(
          Effect.flip
        )
        expect(error).toMatchObject({
          _tag: 'DomainSpecificAgents.AgentNotFound',
          agent: 'stranger',
        })
      }),
    }))

  test('fails on an agent file that is missing or not mode all', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const directory = yield* agentsFolder({
          files: {reviewer: REVIEWER.replace('mode: all', 'mode: subagent')},
        })
        const subagent = yield* joinIn({agent: 'reviewer', directory}).pipe(
          Effect.flip
        )
        const missing = yield* joinIn({agent: 'missing', directory}).pipe(
          Effect.flip
        )
        expect(subagent).toMatchObject({
          _tag: 'DomainSpecificAgents.AgentFileInvalid',
          agent: 'reviewer',
        })
        expect(missing).toMatchObject({
          _tag: 'DomainSpecificAgents.AgentFileInvalid',
          agent: 'missing',
        })
      }),
    }))
})
