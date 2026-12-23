import type {DomainSpecificAgentsShape} from './main.ts'
import type {
  AgentKey,
  ModelSource,
  Permission,
  PermissionEffect,
} from './schemas.ts'

import {Effect, Option, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {OpenCodeService} from '../../lib/opencode-service.ts'
import {AgentFileInvalid, AgentNotFound} from './errors.ts'
import {AgentFrontMatter, Profile} from './schemas.ts'
import {CurrentModelSource, CurrentProfile, Directory} from './settings.ts'

/**
 * A report Schema that decodes with no service, as OpenCode decodes a tool's
 * input.
 */
export type ReportSchema = Schema.Codec<unknown, unknown>

/**
 * An agent file's id and the Schema its report tool decodes, which the agent's
 * feature module owns.
 */
export interface AgentReport {
  readonly id: string
  readonly report: ReportSchema
  readonly guidance?: Effect.Effect<string, Error>
}

export interface LayerInput {
  readonly agents: readonly AgentReport[]
}

export interface ModelRef {
  readonly providerID: string
  readonly id: string
  readonly variant?: string
}

/**
 * An agent's report tool: its name, the Schema its input decodes with, what the
 * model reads about it, and the acknowledgement that asks for the Markdown.
 */
export interface ReportTool {
  readonly name: string
  readonly schema: ReportSchema
  readonly description: string
  readonly received: string
}

/** An agent file, read and decoded, with no Profile joined yet. */
export interface AgentDefinition {
  readonly id: string
  readonly description: string
  readonly mode: 'all'
  readonly model: ModelRef
  readonly steps?: number
  readonly skills: readonly string[]
  readonly permission: Permission
  readonly report: ReportTool
  readonly prompt: string
  readonly guidanceError?: string
}

/** One OpenCode permission rule. */
export interface PermissionRule {
  readonly action: string
  readonly resource: string
  readonly effect: PermissionEffect
}

export interface JoinInput {
  readonly agent: string
}

/**
 * An agent joined with the current Profile: the rules and tools of its
 * sessions, and its Step Record key part.
 */
export interface JoinedAgent {
  readonly agent: AgentDefinition
  readonly profile: Profile
  readonly rules: readonly PermissionRule[]
  readonly tools: readonly string[]
  readonly prompt: string
  readonly key: AgentKey
}

interface ReadInput {
  readonly agent: AgentReport
  readonly directory: string
}

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/u

const MODEL = /^([^/]+)\/([^#]+)(?:#(.+))?$/u

/** OpenCode's provider that runs Claude Code on the developer's own login. */
export const CLAUDE_AGENT = 'claude-agent'

/**
 * The Claude family of a pinned Anthropic model id, which Claude Agent offers
 * as an alias that follows the subscription's current model.
 */
const CLAUDE_FAMILY = /^claude-(opus|sonnet|haiku|fable)-/u

const RECEIVED =
  'Report received. Now write the same report as Markdown as your last message.'

/**
 * OpenCode's v2 action for an agent-file permission key, such as `shell` for
 * `bash`.
 */
const ACTIONS: Readonly<Record<string, string>> = {
  bash: 'shell',
  task: 'subagent',
  write: 'edit',
  patch: 'edit',
}

/** The tools an action names, where one action gates several tools. */
const ACTION_TOOLS: Readonly<Record<string, readonly string[]>> = {
  edit: ['edit', 'write', 'patch'],
  external_directory: [],
}

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Json)
)

function modelOf(name: string): ModelRef {
  const [, providerID = '', id = '', variant] = MODEL.exec(name) ?? []
  return variant === undefined ? {providerID, id} : {providerID, id, variant}
}

interface SessionModelInput {
  readonly model: ModelRef
  readonly source: ModelSource
}

/**
 * The model a session runs on: the agent file's own on `api-key`, and under
 * `subscription` an Anthropic model's Claude family through Claude Agent, with
 * its variant kept as the effort; none for an Anthropic id with no family.
 */
function sessionModel(input: SessionModelInput): ModelRef | undefined {
  const {model, source} = input
  if (source !== 'subscription' || model.providerID !== 'anthropic')
    return model
  const family = CLAUDE_FAMILY.exec(model.id)?.[1]
  if (family === undefined) return undefined
  return {...model, providerID: CLAUDE_AGENT, id: family}
}

function rulesOf(permission: Permission): PermissionRule[] {
  return Object.entries(permission).flatMap(([key, value]) => {
    const action = ACTIONS[key] ?? key
    if (typeof value === 'string')
      return [{action, resource: '*', effect: value}]
    return Object.entries(value).map(([resource, effect]) => ({
      action,
      resource,
      effect,
    }))
  })
}

/**
 * The tools that some rule allows, so a session's tool list can drop every
 * other one.
 */
function toolsOf(rules: readonly PermissionRule[]) {
  const actions = rules
    .filter(rule => rule.effect === 'allow' && rule.action !== '*')
    .flatMap(rule => ACTION_TOOLS[rule.action] ?? [rule.action])
  return [...new Set(actions)]
}

const read = Effect.fnUntraced(function* (input: ReadInput) {
  const {agent, directory} = input
  const path = `${directory}/${agent.id}.md`
  function invalid(reason: string) {
    return new AgentFileInvalid({agent: agent.id, path, reason})
  }
  const text = yield* Files.readText(path)
  if (Option.isNone(text)) return yield* invalid('the file is missing')
  const [, yaml, body] = FRONT_MATTER.exec(text.value) ?? []
  if (yaml === undefined || body === undefined)
    return yield* invalid('it has no front matter')
  const parsed = yield* Effect.try({
    try: () => Bun.YAML.parse(yaml),
    catch: error => invalid(String(error)),
  })
  const front = yield* Schema.decodeUnknownEffect(AgentFrontMatter)(
    parsed
  ).pipe(Effect.mapError(error => invalid(error.message)))
  const model = sessionModel({
    model: modelOf(front.model),
    source: yield* CurrentModelSource,
  })
  if (model === undefined)
    return yield* invalid(
      `${front.model} is no Claude opus, sonnet, haiku or fable model, so a subscription cannot run it`
    )
  const guidance = yield* (agent.guidance ?? Effect.succeed('')).pipe(
    Effect.match({
      onFailure: error => ({
        text: `Review cannot proceed. If asked to review, report this error instead of giving a verdict: ${error.message}`,
        error: error.message,
      }),
      onSuccess: content => ({text: content, error: undefined}),
    })
  )
  return {
    id: agent.id,
    description: front.description,
    mode: front.mode,
    model,
    ...(front.steps === undefined ? {} : {steps: front.steps}),
    skills: front.skills ?? [],
    permission: front.permission ?? {},
    report: {
      name: front.report,
      schema: agent.report,
      description: `Hands ${agent.id}'s whole report on. Call it once, then write the same report as Markdown.`,
      received: RECEIVED,
    },
    prompt: [body.trim(), guidance.text].filter(Boolean).join('\n\n'),
    ...(guidance.error === undefined ? {} : {guidanceError: guidance.error}),
  } satisfies AgentDefinition
})

const versionOf = Effect.fnUntraced(function* (joined: unknown) {
  const text = yield* encodeJson(joined).pipe(Effect.orDie)
  return new Bun.CryptoHasher('sha256').update(text).digest('hex')
})

export function make(input: LayerInput) {
  return Effect.sync(() => {
    const reports = new Map(input.agents.map(agent => [agent.id, agent]))

    const list = Effect.fn('DomainSpecificAgents.list')(function* () {
      const directory = yield* Directory
      return yield* Effect.forEach(
        input.agents,
        agent => read({agent, directory}),
        {concurrency: 'unbounded'}
      )
    })

    const join = Effect.fn('DomainSpecificAgents.join')(function* (
      joinInput: JoinInput
    ) {
      const report = reports.get(joinInput.agent)
      if (report === undefined)
        return yield* new AgentNotFound({agent: joinInput.agent})
      const definition = yield* read({
        agent: report,
        directory: yield* Directory,
      })
      const onService = (yield* CurrentModelSource) === 'service'
      const agent: AgentDefinition = onService
        ? {...definition, model: (yield* yield* OpenCodeService.selected).model}
        : definition
      const profile =
        (yield* CurrentProfile) === 'ci' ? Profile.ci : Profile.local
      const granted: PermissionRule[] = [
        {action: agent.report.name, resource: '*', effect: 'allow'},
        ...agent.skills.map(skill => ({
          action: 'skill',
          resource: skill,
          effect: 'allow' as const,
        })),
      ]
      const profileRules = rulesOf(profile.permission)
      const rules = [...rulesOf(agent.permission), ...profileRules, ...granted]
      const version = yield* versionOf({
        agent: {
          ...agent,
          steps: agent.steps ?? null,
          report: agent.report.name,
        },
        model: {...agent.model, variant: agent.model.variant ?? null},
        profile: {name: profile.name, prompt: profile.prompt},
        rules,
        ...(onService ? {host: 'service'} : {}),
      })
      return {
        agent,
        profile,
        rules,
        tools: toolsOf([...profileRules, ...granted]),
        prompt: profile.prompt,
        key: {agent: agent.id, profile: profile.name, version},
      } satisfies JoinedAgent
    })

    return {list: list(), join} satisfies DomainSpecificAgentsShape
  })
}
