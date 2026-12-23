import type {AgentDefinition} from '../domain-specific-agents/main.ts'
import type {Sdk} from './sdk.ts'
import type {OpenCode} from '@opencode/sdk/effect'

import {Effect} from 'effect'

type HostPlugin = NonNullable<OpenCode.CreateOptions['plugins']>[number]

/** The tools each running session may see and call, by session id. */
export type SessionTools = Map<string, ReadonlySet<string>>

export interface HostPluginInput {
  readonly sdk: Sdk
  readonly definitions: readonly AgentDefinition[]
  readonly sessions: SessionTools
}

interface ModelInput {
  readonly sdk: Sdk
  readonly definition: AgentDefinition
}

interface RequestMessage {
  readonly metadata?: {readonly instruction?: unknown}
}

/**
 * A message that a `read` added from a nested `AGENTS.md`, which OpenCode marks
 * with `metadata.instruction`.
 */
function isNestedInstruction(message: RequestMessage) {
  return message.metadata?.instruction !== undefined
}

function modelOf(input: ModelInput) {
  const {sdk, definition} = input
  const {Model, Provider} = sdk
  const {providerID, id, variant} = definition.model
  return {
    providerID: Provider.ID.make(providerID),
    id: Model.ID.make(id),
    ...(variant === undefined ? {} : {variant: Model.VariantID.make(variant)}),
  }
}

/** How far up a subagent's parents the host looks for the session it started. */
const MAX_PARENTS = 8

const NO_TOOLS: ReadonlySet<string> = new Set()

/**
 * Registers each Domain-specific Agent and its report tool, and closes what
 * deny rules leave open in an operator session: tools a rule cannot remove,
 * such as `opencode_worktree_remove` under an `edit` allow, and nested
 * `AGENTS.md` messages from reads, where a subagent's session takes the tools
 * of the session that started it and any other session takes none.
 */
export function hostPlugin(input: HostPluginInput): HostPlugin {
  const {sdk, definitions, sessions} = input
  return {
    id: 'operator-agent-host',
    effect: context =>
      Effect.gen(function* () {
        yield* context.agent.transform(editor => {
          for (const definition of definitions)
            editor.update(sdk.Agent.ID.make(definition.id), agent => {
              agent.description = definition.description
              agent.mode = definition.mode
              agent.system = definition.prompt
              agent.model = modelOf({sdk, definition})
              agent.permissions = []
              if (definition.steps !== undefined) agent.steps = definition.steps
            })
        })
        yield* context.tool.transform(editor => {
          for (const {report} of definitions)
            editor.add({
              name: report.name,
              description: report.description,
              input: report.schema,
              options: {codemode: false},
              execute: () => Effect.succeed({content: report.received}),
            })
        })
        yield* context.session.hook('context', event =>
          Effect.gen(function* () {
            let allowed = sessions.get(event.sessionID)
            let above: typeof event.sessionID | undefined = event.sessionID
            for (let hops = 0; hops < MAX_PARENTS; hops += 1) {
              if (allowed !== undefined || above === undefined) break
              // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- OpenCode types a plugin's session calls with an unknown error, which the next lines turn into no parent
              above = yield* context.session.get({sessionID: above}).pipe(
                Effect.map(session => session.parentID ?? undefined),
                Effect.orElseSucceed(() => undefined)
              )
              if (above !== undefined) allowed = sessions.get(above)
            }
            const shown = allowed ?? NO_TOOLS
            event.messages = event.messages.filter(
              message => !isNestedInstruction(message)
            )
            event.tools = Object.fromEntries(
              Object.entries(event.tools).filter(([name]) => shown.has(name))
            )
          })
        )
      }),
  }
}
