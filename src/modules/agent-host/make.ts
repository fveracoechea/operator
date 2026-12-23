import type {
  DomainSpecificAgentsShape,
  JoinedAgent,
  PermissionRule,
  ReportSchema,
} from '../domain-specific-agents/main.ts'
import type {AgentHostShape} from './main.ts'
import type {SessionTools} from './plugin.ts'
import type {StepIncompleteReason} from './schemas.ts'
import type {Sdk} from './sdk.ts'
import type {
  AbsolutePath,
  OpenCode,
  Session,
  SessionMessage,
} from '@opencode/sdk/effect'
import type {Duration} from 'effect'

import {Effect, Option, Schedule, Schema, Scope, Stream} from 'effect'

import {Files} from '../../lib/files.ts'
import {Redact} from '../../lib/redact.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Git} from '../git/main.ts'
import {Environment} from './environment.ts'
import {HostFailed, StepIncomplete} from './errors.ts'
import {hostPlugin} from './plugin.ts'
import {loadSdk} from './sdk.ts'
import {
  ClaudeAgentReady,
  CreateHost,
  Logs,
  Skills,
  Timeout,
} from './settings.ts'
import {StopTimeout} from './stop-timeout.ts'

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

interface SessionInput {
  readonly opencode: OpenCode.Interface
  readonly sessionID: Session.ID
}

interface ConverseInput<S extends ReportSchema> extends SessionInput {
  readonly joined: JoinedAgent
  readonly run: RunInput<S>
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

function hostFailed(operation: string) {
  return Effect.mapError(
    (cause: unknown) =>
      new HostFailed({operation, reason: String(cause), cause})
  )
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

/**
 * The input of the last completed call of the report tool, which OpenCode
 * already decoded once.
 */
function reportCall(
  context: readonly SessionMessage.Info[],
  tool: string
): Option.Option<unknown> {
  const call = context
    .flatMap(message => (message.type === 'assistant' ? message.content : []))
    .findLast(
      part =>
        part.type === 'tool' &&
        part.name === tool &&
        part.state.status === 'completed'
    )
  if (call?.type !== 'tool' || call.state.status !== 'completed')
    return Option.none()
  return Option.some(call.state.input)
}

function missingReason(
  context: readonly SessionMessage.Info[],
  steps: number | undefined
): StepIncompleteReason {
  const used = context.filter(message => message.type === 'assistant').length
  return steps !== undefined && used >= steps ? 'steps-exhausted' : 'no-report'
}

const writeLog = Effect.fnUntraced(
  function* (input: SessionInput) {
    const {opencode, sessionID} = input
    const events = yield* Stream.runCollect(
      opencode.experimental.session.log({sessionID})
    )
    const lines = yield* Effect.forEach(events, event => encodeJson(event), {
      concurrency: 1,
    })
    const secrets = yield* Environment.secrets
    const quoted = yield* Effect.forEach(
      secrets,
      secret => encodeJson(secret),
      {concurrency: 1}
    )
    const text = Redact.text({
      text: lines.map(line => `${line}\n`).join(''),
      secrets: [...secrets, ...quoted.map(secret => secret.slice(1, -1))],
    })
    yield* Files.writeText({path: `${yield* Logs}/${sessionID}.jsonl`, text})
  },
  Effect.catchCause(cause =>
    Effect.logWarning('Could not write the session event log', cause)
  )
)

export const make = Effect.gen(function* () {
  const agents = yield* DomainSpecificAgents
  const git = yield* Git
  const scope = yield* Scope.Scope
  const sessions: SessionTools = new Map()
  const host = yield* Effect.cached(
    start({agents, sessions}).pipe(Scope.provide(scope))
  )

  function treeOf(cwd: string | undefined) {
    return cwd === undefined ? Effect.undefined : git.treeHash({cwd})
  }

  const converse = Effect.fnUntraced(function* <S extends ReportSchema>(
    input: ConverseInput<S>
  ) {
    const {opencode, sessionID, joined, run} = input
    function fail(reason: StepIncompleteReason) {
      return new StepIncomplete({agent: joined.agent.id, sessionID, reason})
    }
    const before = yield* treeOf(run.cwd)
    yield* opencode.sessions
      .prompt({sessionID, text: `${joined.prompt}\n\n${run.prompt}`})
      .pipe(hostFailed('prompt'))
    const finished = yield* opencode.experimental.session
      .wait({sessionID})
      .pipe(
        hostFailed('wait'),
        Effect.timeoutOption(run.timeout ?? (yield* Timeout))
      )
    if (Option.isNone(finished)) {
      const grace = yield* StopTimeout
      yield* opencode.sessions
        .interrupt({sessionID})
        .pipe(
          Effect.andThen(opencode.experimental.session.wait({sessionID})),
          hostFailed('interrupt'),
          Effect.timeoutOption(grace),
          Effect.ignore
        )
      return yield* fail('timeout')
    }
    const context = yield* opencode.sessions
      .context({sessionID})
      .pipe(hostFailed('read the session'))
    const after = yield* treeOf(run.cwd)
    if (after !== before) return yield* fail('tree-changed')
    const called = reportCall(context, joined.agent.report.name)
    if (Option.isNone(called))
      return yield* fail(missingReason(context, joined.agent.steps))
    return yield* Schema.decodeUnknownEffect(run.report)(called.value).pipe(
      Effect.mapError(() => fail('no-report'))
    )
  })

  const runSession: <S extends ReportSchema>(
    input: RunInput<S>
  ) => Effect.Effect<
    S['Type'],
    Effect.Error<ReturnType<AgentHostShape['run']>>,
    Scope.Scope
  > = Effect.fnUntraced(function* <S extends ReportSchema>(input: RunInput<S>) {
    const joined = yield* agents.join({agent: input.agent})
    const {opencode, sdk} = yield* host
    const directory = sdk.AbsolutePath.make(
      input.cwd ?? (yield* Files.tempFolder)
    )
    const readyInput = {opencode, sdk, directory, agent: joined.agent}
    yield* registered(readyInput)
    yield* modelReady(readyInput)
    const session = yield* opencode.sessions
      .create({
        location: sdk.Location.Ref.make({directory}),
        agent: sdk.Agent.ID.make(input.agent),
        permissions: [...joined.rules, ...readRules(input.reads ?? [])],
        title: input.agent,
      })
      .pipe(hostFailed('create a session'))
    const sessionID = session.id
    sessions.set(sessionID, new Set(joined.tools))
    return yield* converse({opencode, sessionID, joined, run: input}).pipe(
      Effect.ensuring(writeLog({opencode, sessionID})),
      Effect.ensuring(Effect.sync(() => sessions.delete(sessionID)))
    )
  })

  const run = Effect.fn('AgentHost.run')(function* <S extends ReportSchema>(
    input: RunInput<S>
  ) {
    return yield* Effect.scoped(runSession(input))
  })

  return {run} satisfies AgentHostShape
})
