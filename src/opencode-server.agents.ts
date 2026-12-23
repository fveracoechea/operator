import type {JoinedAgent} from './modules/domain-specific-agents/main.ts'
import type {Plugin} from '@opencode/plugin'

import {Model, Provider} from '@opencode/plugin'
import {Config, Effect, Option} from 'effect'

import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {standard} from './opencode-server.workflows.ts'

export const localAgents = Effect.fn('OpencodeServer.localAgents')(
  function* () {
    const source = yield* Config.option(
      DomainSpecificAgents.modelSourceVariable
    )
    const agents = yield* DomainSpecificAgents
    const joined = yield* Effect.gen(function* () {
      const definitions = yield* agents.list
      return yield* Effect.forEach(
        definitions,
        definition => agents.join({agent: definition.id}),
        {concurrency: 'unbounded'}
      )
    }).pipe(
      Effect.provideService(
        DomainSpecificAgents.ModelSource,
        Option.getOrElse(source, () => 'api-key' as const)
      )
    )
    return {joined, inheritModel: Option.isNone(source)}
  },
  Effect.provideService(DomainSpecificAgents.Profile, 'local')
)

interface AgentsInput {
  readonly context: Plugin.Context
  readonly joined: readonly JoinedAgent[]
  readonly inheritModel: boolean
}

async function defaultModel(context: Plugin.Context) {
  const {data} = await context.model.default()
  if (data === null) return undefined
  return {
    providerID: Provider.ID.make(data.providerID),
    id: Model.ID.make(data.id),
  }
}

function pinnedModel(agent: JoinedAgent['agent']) {
  const {providerID, id, variant} = agent.model
  return {
    providerID: Provider.ID.make(providerID),
    id: Model.ID.make(id),
    ...(variant === undefined ? {} : {variant: Model.VariantID.make(variant)}),
  }
}

/**
 * Registers each agent as an agent mode and a subagent with its report tool,
 * which only its own agent's requests carry.
 */
export async function registerAgents(input: AgentsInput) {
  const {context, joined, inheritModel} = input
  let inherited = inheritModel ? await defaultModel(context) : undefined
  await context.agent.transform(editor => {
    for (const {agent, prompt, rules} of joined) {
      const model = inheritModel ? inherited : pinnedModel(agent)
      editor.update(agent.id, registered => {
        registered.description = agent.description
        registered.mode = agent.mode
        registered.hidden = false
        registered.system = `${agent.prompt}\n\n${prompt}`
        registered.model = model
        registered.permissions = rules.map(rule => ({...rule}))
        if (agent.steps !== undefined) registered.steps = agent.steps
      })
    }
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
  return Effect.promise(async signal => {
    if (!inheritModel) return
    const events = context.event.subscribe({types: ['model.updated'], signal})
    for await (const event of events) {
      if (event.location?.directory !== context.location.directory) continue
      const next = await defaultModel(context)
      if (
        next?.providerID === inherited?.providerID &&
        next?.id === inherited?.id
      )
        continue
      inherited = next
      await context.agent.reload()
    }
  })
}
