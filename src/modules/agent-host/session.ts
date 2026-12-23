import type {JoinedAgent, ReportSchema} from '../domain-specific-agents/main.ts'
import type {GitShape} from '../git/main.ts'
import type {RunInput} from './make.ts'
import type {StepIncompleteReason} from './schemas.ts'
import type {SessionMessageInfo} from '@opencode/client'
import type {SessionMessage} from '@opencode/sdk/effect'

import {Effect, Option, Schema, Stream} from 'effect'

import {Files} from '../../lib/files.ts'
import {Redact} from '../../lib/redact.ts'
import {Environment} from './environment.ts'
import {HostFailed, StepIncomplete} from './errors.ts'
import {Logs, Timeout} from './settings.ts'
import {StopTimeout} from './stop-timeout.ts'

type Messages = readonly (SessionMessage.Info | SessionMessageInfo)[]
type AssistantContent = Extract<
  Messages[number],
  {type: 'assistant'}
>['content'][number]

export interface AgentSession {
  readonly id: string
  readonly prompt: (text: string) => Effect.Effect<unknown, HostFailed>
  readonly wait: Effect.Effect<unknown, HostFailed>
  readonly stop: Effect.Effect<unknown, HostFailed>
  readonly context: Effect.Effect<Messages, HostFailed>
  readonly log: Stream.Stream<unknown, HostFailed>
}

interface Conversation<S extends ReportSchema> {
  readonly session: AgentSession
  readonly git: GitShape
  readonly joined: JoinedAgent
  readonly run: RunInput<S>
  readonly pinModel?: boolean
}

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

function reportCall(context: Messages, tool: string): Option.Option<unknown> {
  const call = context
    .flatMap<AssistantContent>(message =>
      message.type === 'assistant' ? message.content : []
    )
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
  context: Messages,
  steps: number | undefined
): StepIncompleteReason {
  const used = context.filter(message => message.type === 'assistant').length
  return steps !== undefined && used >= steps ? 'steps-exhausted' : 'no-report'
}

const writeLog = Effect.fnUntraced(
  function* (session: AgentSession) {
    const events = yield* Stream.runCollect(session.log)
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
    yield* Files.writeText({path: `${yield* Logs}/${session.id}.jsonl`, text})
  },
  Effect.catchCause(cause =>
    Effect.logWarning('Could not write the session event log', cause)
  )
)

export const converse = Effect.fnUntraced(function* <S extends ReportSchema>(
  input: Conversation<S>
) {
  const {session, git, joined, run, pinModel} = input
  const {agent} = joined
  const grace = yield* StopTimeout
  const timeout = run.timeout ?? (yield* Timeout)
  const tree =
    run.cwd === undefined ? Effect.undefined : git.treeHash({cwd: run.cwd})
  function fail(reason: StepIncompleteReason) {
    return new StepIncomplete({agent: agent.id, sessionID: session.id, reason})
  }
  return yield* Effect.gen(function* () {
    const before = yield* tree
    yield* session.prompt(`${joined.prompt}\n\n${run.prompt}`)
    yield* session.wait.pipe(
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () => Effect.fail(fail('timeout')),
      })
    )
    const context = yield* session.context
    const after = yield* tree
    if (after !== before) return yield* fail('tree-changed')
    if (
      pinModel === true &&
      context.some(
        message =>
          message.type === 'assistant' &&
          (message.model.providerID !== agent.model.providerID ||
            message.model.id !== agent.model.id)
      )
    )
      return yield* new HostFailed({
        operation: 'read the session report',
        reason:
          'OpenCode used a different model than the one in the Step Record key',
      })
    const called = reportCall(context, agent.report.name)
    if (Option.isNone(called))
      return yield* fail(missingReason(context, agent.steps))
    return yield* Schema.decodeUnknownEffect(run.report)(called.value).pipe(
      Effect.mapError(() => fail('no-report'))
    )
  }).pipe(
    Effect.onError(() =>
      session.stop.pipe(
        Effect.interruptible,
        Effect.timeout(grace),
        Effect.ignore({
          log: 'Warn',
          message: 'Could not stop the agent session',
        })
      )
    ),
    Effect.ensuring(writeLog(session))
  )
})
