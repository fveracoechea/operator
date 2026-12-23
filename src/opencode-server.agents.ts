import type {JoinedAgent} from './modules/domain-specific-agents/main.ts'
import type {Plugin} from '@opencode/plugin'

import {Model, Provider} from '@opencode/plugin'
import {Config, Effect} from 'effect'

import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {standard} from './opencode-server.workflows.ts'

/**
 * The model source of a direct use, the developer's Claude subscription unless
 * `OPERATOR_MODEL_SOURCE` says `api-key`.
 */
const LocalModelSource = DomainSpecificAgents.modelSourceVariable.pipe(
  Config.withDefault('subscription' as const)
)

/**
 * Every Domain-specific Agent joined with the `local` Profile, the rights a
 * direct use runs with in the developer's own OpenCode, on the developer's
 * subscription by default.
 */
export const localAgents = Effect.fn('OpencodeServer.localAgents')(
  function* () {
    const agents = yield* DomainSpecificAgents
    const definitions = yield* agents.list
    return yield* Effect.forEach(
      definitions,
      definition => agents.join({agent: definition.id}),
      {concurrency: 'unbounded'}
    )
  },
  Effect.provideService(DomainSpecificAgents.Profile, 'local'),
  Effect.provideServiceEffect(
    DomainSpecificAgents.ModelSource,
    LocalModelSource
  )
)

interface AgentsInput {
  readonly context: Plugin.Context
  readonly joined: readonly JoinedAgent[]
}

/**
 * Registers each agent as an agent mode and a subagent with its report tool,
 * which only its own agent's requests carry.
 */
export async function registerAgents(input: AgentsInput) {
  const {context, joined} = input
  await context.agent.transform(editor => {
    for (const {agent, prompt, rules} of joined)
      editor.update(agent.id, registered => {
        const {providerID, id, variant} = agent.model
        registered.description = agent.description
        registered.mode = agent.mode
        registered.hidden = false
        registered.system = `${agent.prompt}\n\n${prompt}`
        registered.model = {
          providerID: Provider.ID.make(providerID),
          id: Model.ID.make(id),
          ...(variant === undefined
            ? {}
            : {variant: Model.VariantID.make(variant)}),
        }
        registered.permissions = rules.map(rule => ({...rule}))
        if (agent.steps !== undefined) registered.steps = agent.steps
      })
  })
  await context.tool.transform(editor => {
    for (const {agent} of joined)
      editor.add({
        name: agent.report.name,
        description: agent.report.description,
        input: standard(agent.report.schema),
        options: {codemode: false},
        // oxlint-disable-next-line unicorn/no-useless-promise-resolve-reject -- OpenCode's Promise tool API takes a Promise, and promise-function-async rejects the sync function that would return one
        execute: async () => Promise.resolve({content: agent.report.received}),
      })
  })
  const owners = new Map(
    joined.map(({agent}) => [agent.report.name, agent.id] as const)
  )
  await context.session.hook('context', event => {
    event.tools = Object.fromEntries(
      Object.entries(event.tools).filter(([name]) => {
        const owner = owners.get(name)
        return owner === undefined || owner === event.agent
      })
    )
  })
}
