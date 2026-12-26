import type {
  JoinedAgent,
  ModelSource,
} from './modules/domain-specific-agents/main.ts'
import type {Plugin} from '@opencode/plugin'

import {Model, Provider} from '@opencode/plugin'
import {Config, Effect, Option, Schema} from 'effect'

import {OpenCodeService} from './lib/opencode-service.ts'
import {Adr} from './modules/adr/main.ts'
import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {Review} from './modules/review/main.ts'
import {standard} from './opencode-server.workflows.ts'

export const localAgents = Effect.fn('OpencodeServer.localAgents')(
  function* () {
    const source = yield* Config.option(
      DomainSpecificAgents.modelSourceVariable
    )
    const selected = Option.getOrElse(source, () => 'service' as const)
    const agents = yield* DomainSpecificAgents
    const registrations = yield* Effect.gen(function* () {
      const definitions = yield* agents.list
      return yield* Effect.forEach(
        definitions,
        definition =>
          agents.join({agent: definition.id}).pipe(
            Effect.map(({agent, rules, tools, prompt}) => ({
              agent,
              rules,
              tools,
              system: `${agent.prompt}\n\n${prompt}`,
            }))
          ),
        {concurrency: 'unbounded'}
      )
    }).pipe(
      Effect.provideService(
        DomainSpecificAgents.ModelSource,
        selected === 'service' ? 'api-key' : selected
      )
    )
    return {registrations, modelSource: selected}
  },
  Effect.provideService(DomainSpecificAgents.Profile, 'local')
)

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

type SessionID = Parameters<Plugin.Context['session']['get']>[0]['sessionID']

interface RequestMessage {
  readonly metadata?: Readonly<Record<string, unknown>> | undefined
  readonly role: string
  readonly id?: string | undefined
}

/**
 * OpenCode 2.5.1 drops the metadata and id when it converts a stored
 * instruction notice to a system message.
 */
function isInstructionUpdate(message: RequestMessage) {
  const {metadata, role, id} = message
  return (
    metadata?.notice === 'instructions' ||
    (role === 'system' && id === undefined)
  )
}

interface WorkflowScope {
  readonly agent: unknown
  readonly root: boolean
}

async function workflowScope(
  context: Plugin.Context,
  sessionID: SessionID
): Promise<WorkflowScope | undefined> {
  const session = await context.session.get({sessionID})
  const marker = session.metadata?.[OpenCodeService.workflowAgent]
  if (marker !== undefined)
    return {agent: marker, root: session.parentID === undefined}
  if (session.parentID === undefined) return undefined
  const parent = await workflowScope(context, session.parentID)
  return parent === undefined ? undefined : {agent: parent.agent, root: false}
}

interface AgentRegistration {
  readonly agent: JoinedAgent['agent']
  readonly rules: JoinedAgent['rules']
  readonly tools: JoinedAgent['tools']
  readonly system: string
}

interface WorkflowScopeInput {
  readonly context: Plugin.Context
  readonly registrations: readonly AgentRegistration[]
}

interface AgentsInput extends WorkflowScopeInput {
  readonly modelSource: ModelSource
}

interface RegisterReviewerModelCheckInput {
  readonly context: Plugin.Context
  readonly modelSource: 'api-key' | 'subscription'
}

const isNewSubagentWithoutModelOverride = Schema.is(
  Schema.Struct({
    agent: Schema.String,
    model: Schema.optionalKey(Schema.Literal('')),
    sessionID: Schema.optionalKey(Schema.Literal('')),
  })
)

async function registerReviewerModelCheck(
  input: RegisterReviewerModelCheckInput
) {
  const {context, modelSource} = input
  const reviewers = new Set<string>(Review.agents.map(agent => agent.id))
  const connect =
    modelSource === 'subscription'
      ? 'Connect Claude Agent with `opencode auth login claude-agent`'
      : 'Connect the pinned model’s provider with `/connect`'
  await context.tool.hook('execute.before', async event => {
    if (event.tool !== 'subagent') return
    if (!isNewSubagentWithoutModelOverride(event.input)) return
    const {agent} = event.input
    if (!reviewers.has(agent)) return
    const {data} = await context.agent.get({agentID: agent})
    const model = data?.model
    if (model === undefined || model === null) return
    const {providerID, id, variant} = model
    const {data: available} = await context.model.list({types: ['chat']})
    const listed = available.find(
      entry => entry.providerID === providerID && entry.id === id
    )
    if (
      listed !== undefined &&
      (variant === undefined ||
        variant === 'default' ||
        listed.variants.some(entry => entry.id === variant))
    )
      return
    const recovery =
      listed === undefined
        ? connect
        : 'Ask to use an available model and variant from OpenCode’s models tool'
    const variantSuffix = variant === undefined ? '' : `#${variant}`
    throw new Error(
      `Model unavailable for ${agent}: ${providerID}/${id}${variantSuffix} (OPERATOR_MODEL_SOURCE=${modelSource}). ${recovery}, or unset OPERATOR_MODEL_SOURCE in the OpenCode service environment and restart the service to use its default model.`
    )
  })
}

async function registerWorkflowScope(input: WorkflowScopeInput) {
  const {context, registrations} = input
  const owners = new Map(
    registrations.map(({agent}) => [agent.report.name, agent.id] as const)
  )
  const allowed = new Map(
    registrations.map(({agent, tools}) => [agent.id, new Set(tools)] as const)
  )
  const critic = registrations.find(({agent}) => agent.id === Adr.critic.id)
  const guidanceError = critic?.agent.guidanceError
  const unavailableReport =
    guidanceError === undefined ? undefined : critic?.agent.report.name
  await context.session.hook('context', async event => {
    const scope = await workflowScope(context, event.sessionID)
    const isCritic = critic !== undefined && event.agent === critic.agent.id
    const isAdrReview = isCritic || scope?.agent === Adr.critic.id
    if (isCritic) event.system = [{type: 'text', text: critic.system}]
    if (isCritic || scope !== undefined)
      event.messages = event.messages.filter(
        message =>
          message.metadata?.instruction === undefined &&
          !(isAdrReview && isInstructionUpdate(message))
      )
    if (scope !== undefined) {
      const tools =
        typeof scope.agent === 'string' ? allowed.get(scope.agent) : undefined
      event.tools = Object.fromEntries(
        Object.entries(event.tools).filter(
          ([name]) =>
            name !== unavailableReport &&
            tools?.has(name) === true &&
            (!owners.has(name) || scope.root)
        )
      )
      return
    }
    event.tools = Object.fromEntries(
      Object.entries(event.tools).filter(([name]) => {
        const owner = owners.get(name)
        return (
          name !== unavailableReport &&
          (owner === undefined || owner === event.agent)
        )
      })
    )
  })
  await context.rpc.register(OpenCodeService.workflow, {
    ready: async (_input, call) => {
      const {data} = await context.agent.list()
      const registered = new Set<string>(data.map(agent => agent.id))
      if ([...allowed.keys()].some(agent => !registered.has(agent)))
        return call.error(
          'agents_pending',
          'Operator Workflow agents are still loading',
          {}
        )
      return {}
    },
    adrReviewGuidance: async (_input, call) => {
      if (guidanceError !== undefined)
        return call.error('guidance_unavailable', guidanceError, {})
      const {data} = await context.agent.list()
      if (!data.some(agent => agent.id === Adr.critic.id))
        return call.error(
          'guidance_unavailable',
          'The Operator plugin has no ADR critic. Reinstall the pinned Operator release, then rerun the review.',
          {}
        )
      return {}
    },
  })
}

/**
 * Registers each agent as an agent mode and a subagent with its report tool,
 * which only its own agent's requests carry.
 */
export async function registerAgents(input: AgentsInput) {
  const {context, registrations, modelSource} = input
  const inheritModel = modelSource === 'service'
  let inherited = inheritModel ? await defaultModel(context) : undefined
  await context.agent.transform(editor => {
    for (const {agent, system, rules} of registrations) {
      const model = inheritModel ? inherited : pinnedModel(agent)
      editor.update(agent.id, registered => {
        registered.description = agent.description
        registered.mode = agent.mode
        registered.hidden = false
        registered.system = system
        registered.model = model
        registered.permissions = rules.map(rule => ({...rule}))
        if (agent.steps !== undefined) registered.steps = agent.steps
      })
    }
  })
  if (modelSource !== 'service')
    await registerReviewerModelCheck({context, modelSource})
  await context.tool.transform(editor => {
    for (const {agent} of registrations)
      editor.add({
        name: agent.report.name,
        description: agent.report.description,
        input: standard(agent.report.schema),
        options: {codemode: false},
        // oxlint-disable-next-line unicorn/no-useless-promise-resolve-reject -- OpenCode's Promise tool API takes a Promise, and promise-function-async rejects the sync function that would return one
        execute: async () => Promise.resolve({content: agent.report.received}),
      })
  })
  await registerWorkflowScope(input)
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
