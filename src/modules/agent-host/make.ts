import type {
  DomainSpecificAgentsShape,
  JoinedAgent,
  PermissionRule,
  ReportSchema,
} from '../domain-specific-agents/main.ts'
import type {AgentHostShape} from './main.ts'
import type {SessionTools} from './plugin.ts'
import type {Sdk} from './sdk.ts'
import type {AbsolutePath, OpenCode} from '@opencode/sdk/effect'
import type {Duration} from 'effect'

import {Effect, Option, Schedule, Schema, Scope, Stream} from 'effect'

import {Files} from '../../lib/files.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Git} from '../git/main.ts'
import {Environment} from './environment.ts'
import {hostError, HostFailed, hostFailed} from './errors.ts'
import {hostPlugin} from './plugin.ts'
import {loadSdk} from './sdk.ts'
import {serviceSession} from './service-session.ts'
import {converse} from './session.ts'
import {ClaudeAgentReady, CreateHost, Skills} from './settings.ts'

const CLAUDE_AGENT = DomainSpecificAgents.claudeAgent

/**
 * A session with no `cwd` runs in an empty folder of the host's own, for an
 * agent that works on its prompt alone; only the `ci` Profile keeps it from
 * reading outside that folder.
 */
export interface RunInput<S extends ReportSchema> {
  readonly agent: string
  readonly report: S
  readonly cwd?: string
  readonly prompt: string
  readonly timeout?: Duration.Input
  readonly reads?: readonly string[]
}

interface StartInput {
  readonly agents: DomainSpecificAgentsShape
  readonly sessions: SessionTools
}

interface ReadyInput {
  readonly opencode: OpenCode.Interface
  readonly sdk: Sdk
  readonly directory: AbsolutePath
  readonly agent: JoinedAgent['agent']
}

interface ClaudeAgentInput {
  readonly opencode: OpenCode.Interface
  readonly sdk: Sdk
  readonly directory: string
}

/** The Claude Agent sign-in method, which reads the Claude Code login. */
const CLAUDE_LOGIN = 'claude-login'

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

/**
 * Rules after the agent's and the Profile's, so a session reads the folders
 * outside its checkout that its caller names, such as a base worktree, also
 * under a Profile that denies every other outside folder.
 */
function readRules(folders: readonly string[]): PermissionRule[] {
  return folders.map(folder => ({
    action: 'external_directory',
    resource: `${folder}/*`,
    effect: 'allow',
  }))
}

/**
 * Connects OpenCode's Claude Agent provider to the Claude Code login, which the
 * host's own empty home never holds, once the provider's plugin registers it.
 */
const connectClaudeAgent = Effect.fnUntraced(function* (
  input: ClaudeAgentInput
) {
  const {opencode, sdk, directory} = input
  const location = {directory}
  yield* opencode.integration.list({location}).pipe(
    hostFailed('list integrations'),
    Effect.repeat({
      until: list => list.data.some(found => found.id === CLAUDE_AGENT),
      schedule: Schedule.spaced('100 millis'),
    }),
    Effect.timeoutOrElse({
      duration: '30 seconds',
      orElse: () =>
        Effect.fail(
          new HostFailed({
            operation: 'connect Claude Agent',
            reason: 'OpenCode never registered the Claude Agent provider',
          })
        ),
    })
  )
  yield* opencode.integration.connect
    .external({
      integrationID: sdk.Integration.ID.make(CLAUDE_AGENT),
      methodID: sdk.Integration.MethodID.make(CLAUDE_LOGIN),
      location,
    })
    .pipe(hostFailed('connect Claude Agent'))
})

/** Why Claude Agent offers no model, as its connection reports it. */
const claudeAgentProblem = Effect.fnUntraced(function* (
  input: ClaudeAgentInput
) {
  const {opencode, sdk, directory} = input
  const found = yield* opencode.integration
    .get({
      integrationID: sdk.Integration.ID.make(CLAUDE_AGENT),
      location: {directory},
    })
    .pipe(Effect.option)
  const message = Option.flatMap(found, ({data}) =>
    Option.fromNullishOr(
      data.connections.find(connection => connection.status !== undefined)
        ?.status?.message
    )
  )
  return Option.getOrElse(
    message,
    () =>
      'Claude Agent listed no model in time: run `claude auth login`, then try again'
  )
})

const start = Effect.fnUntraced(function* (input: StartInput) {
  const {agents, sessions} = input
  const home = yield* Files.tempFolder
  const config = yield* Files.tempFolder
  yield* Environment.ownHome(home)
  const definitions = yield* agents.list
  const content = yield* encodeJson({skills: yield* Skills}).pipe(Effect.orDie)
  const create = yield* CreateHost
  const sdk = yield* loadSdk
  const opencode = yield* create({
    config: {directory: config, project: false, claude: false, content},
    instructions: {claude: false},
    fs: {filewatcher: false},
    events: {persist: true},
    plugins: [hostPlugin({sdk, definitions, sessions})],
  }).pipe(hostFailed('start'))
  if (definitions.some(({model}) => model.providerID === CLAUDE_AGENT))
    yield* connectClaudeAgent({opencode, sdk, directory: config})
  return {opencode, sdk}
})

/**
 * Waits until the host's plugin has registered the agent for the session's
 * folder, since plugins load in the background.
 */
const registered = Effect.fnUntraced(function* (input: ReadyInput) {
  const {opencode, directory, agent} = input
  yield* opencode.agent.list({location: {directory}}).pipe(
    hostFailed('list agents'),
    Effect.repeat({
      until: list => list.data.some(found => found.id === agent.id),
      schedule: Schedule.spaced('20 millis'),
    }),
    Effect.timeoutOrElse({
      duration: '10 seconds',
      orElse: () =>
        Effect.fail(
          new HostFailed({
            operation: 'register agents',
            reason: `${agent.id} never appeared`,
          })
        ),
    })
  )
})

/**
 * Waits until Claude Agent offers the agent's model in the session's folder,
 * since it lists its models only once it has checked the Claude Code login.
 */
const modelReady = Effect.fnUntraced(function* (input: ReadyInput) {
  const {opencode, sdk, directory, agent} = input
  const {providerID, id} = agent.model
  if (providerID !== CLAUDE_AGENT) return
  yield* opencode.model.list({location: {directory}}).pipe(
    hostFailed('list models'),
    Effect.repeat({
      until: list =>
        list.data.some(
          model => model.providerID === providerID && model.id === id
        ),
      schedule: Schedule.spaced('250 millis'),
    }),
    Effect.timeoutOrElse({
      duration: yield* ClaudeAgentReady,
      orElse: () =>
        Effect.flatMap(claudeAgentProblem({opencode, sdk, directory}), reason =>
          Effect.fail(
            new HostFailed({operation: 'connect Claude Agent', reason})
          )
        ),
    })
  )
})

export const make = Effect.gen(function* () {
  const agents = yield* DomainSpecificAgents
  const git = yield* Git
  const scope = yield* Scope.Scope
  const sessions: SessionTools = new Map()
  const host = yield* Effect.cached(
    start({agents, sessions}).pipe(Scope.provide(scope))
  )

  const runSession: <S extends ReportSchema>(
    input: RunInput<S>
  ) => Effect.Effect<
    S['Type'],
    Effect.Error<ReturnType<AgentHostShape['run']>>,
    Scope.Scope
  > = Effect.fnUntraced(function* <S extends ReportSchema>(input: RunInput<S>) {
    const joined = yield* agents.join({agent: input.agent}).pipe(
      Effect.catchTag('OpenCodeService.Unavailable', error =>
        Effect.fail(
          new HostFailed({
            operation: 'select the service model',
            reason: error.reason,
            cause: error.cause,
          })
        )
      )
    )
    const cwd = input.cwd ?? (yield* Files.tempFolder)
    const permissions = [...joined.rules, ...readRules(input.reads ?? [])]
    if ((yield* DomainSpecificAgents.ModelSource) === 'service') {
      const session = yield* serviceSession({
        directory: cwd,
        joined,
        permissions,
      })
      return yield* converse({git, session, joined, run: input, pinModel: true})
    }
    const {opencode, sdk} = yield* host
    const directory = sdk.AbsolutePath.make(cwd)
    const readyInput = {opencode, sdk, directory, agent: joined.agent}
    yield* registered(readyInput)
    yield* modelReady(readyInput)
    const session = yield* opencode.sessions
      .create({
        location: sdk.Location.Ref.make({directory}),
        agent: sdk.Agent.ID.make(input.agent),
        permissions,
        title: input.agent,
      })
      .pipe(hostFailed('create a session'))
    const sessionID = session.id
    sessions.set(sessionID, new Set(joined.tools))
    const wait = opencode.experimental.session
      .wait({sessionID})
      .pipe(hostFailed('wait'))
    return yield* converse({
      git,
      joined,
      run: input,
      session: {
        id: sessionID,
        prompt: text =>
          opencode.sessions
            .prompt({sessionID, text})
            .pipe(hostFailed('prompt')),
        wait,
        stop: opencode.sessions
          .interrupt({sessionID})
          .pipe(hostFailed('interrupt'), Effect.andThen(wait)),
        context: opencode.sessions
          .context({sessionID})
          .pipe(hostFailed('read the session')),
        log: opencode.experimental.session
          .log({sessionID})
          .pipe(Stream.mapError(hostError('read the session log'))),
      },
    }).pipe(Effect.ensuring(Effect.sync(() => sessions.delete(sessionID))))
  })

  const run = Effect.fn('AgentHost.run')(function* <S extends ReportSchema>(
    input: RunInput<S>
  ) {
    return yield* Effect.scoped(runSession(input))
  })

  return {run} satisfies AgentHostShape
})
