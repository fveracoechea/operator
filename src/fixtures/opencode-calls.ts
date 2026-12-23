import type {
  Logged,
  PluginContext,
  Request,
  Response,
} from './opencode-server.ts'
import type {OpenCode, SessionMessage} from '@opencode/sdk/effect'
import type {Layer} from 'effect'

import {Effect} from 'effect'

import {Files} from '../lib/files.ts'
import {OpencodeTest} from '../lib/opencode-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {converse, serve} from './opencode-server.ts'

/** One tool call the fake model makes, with the input it fills in. */
export interface ToolCall {
  readonly tool: string
  readonly input: Record<string, unknown>
}

/** What one tool call left in the session: its content, or its error. */
export type Outcome =
  | {readonly status: 'completed'; readonly text: string}
  | {readonly status: 'error'; readonly message: string}

/** The text of every user message, where a prompt names its script. */
function promptOf(request: Request) {
  return request.messages
    .flatMap(message =>
      message.role === 'user'
        ? message.content.flatMap(part =>
            part.type === 'text' ? [part.text] : []
          )
        : []
    )
    .join('\n')
}

function turnOf(request: Request) {
  return request.messages.filter(message => message.role === 'tool').length
}

/**
 * The fake model for sessions whose prompt names a script: each request makes
 * the script's next tool call, one per turn, and ends the session after the
 * last.
 */
export function scripted() {
  const scripts = new Map<string, readonly ToolCall[]>()
  function add(calls: readonly ToolCall[]) {
    const key = `script-${scripts.size + 1}`
    scripts.set(key, calls)
    return key
  }
  function respond(request: Request): Response {
    if (request.tools.length === 0) return OpencodeTest.text('title', 'title')
    const prompt = promptOf(request)
    const key = [...scripts.keys()].find(name => prompt.includes(`${name}.`))
    const turn = turnOf(request)
    const call = key === undefined ? undefined : scripts.get(key)?.[turn]
    return call === undefined
      ? OpencodeTest.text('Done.', `done-${turn}`)
      : OpencodeTest.toolCall(`${key}-${turn}`, call.tool, call.input)
  }
  return {add, respond}
}

export type Script = ReturnType<typeof scripted>

function outcomeOf(state: SessionMessage.ToolState): readonly Outcome[] {
  if (state.status === 'completed')
    return [
      {
        status: 'completed',
        text: state.content
          .flatMap(item => (item.type === 'text' ? [item.text] : []))
          .join(''),
      },
    ]
  if (state.status === 'error')
    return [{status: 'error', message: state.error.message}]
  return []
}

export interface RunInput {
  readonly opencode: OpenCode.Interface
  readonly directory: string
  readonly script: Script
  readonly calls: readonly ToolCall[]
}

/**
 * Runs the calls in a new session, one per turn, and answers each one's
 * outcome in order, with the session's id.
 */
export const run = Effect.fn('OpencodeCallsTest.run')(function* (
  input: RunInput
) {
  const {opencode, directory, script, calls} = input
  const key = script.add(calls)
  const sessionID = yield* converse({opencode, directory, text: `Run ${key}.`})
  const context = yield* opencode.sessions
    .context({sessionID})
    .pipe(Effect.orDie)
  const outcomes = context.flatMap(message =>
    message.type === 'assistant'
      ? message.content.flatMap(part =>
          part.type === 'tool' ? outcomeOf(part.state) : []
        )
      : []
  )
  return {sessionID, outcomes}
})

/** A model OpenCode offers `patch` to, in place of `edit` and `write`. */
export const GPT = 'openai/gpt-5.5'

export function shell(command: string): ToolCall {
  return {tool: 'shell', input: {command, description: command}}
}

export function write(path: string, content = 'x\n'): ToolCall {
  return {tool: 'write', input: {path, content}}
}

export function patch(...body: readonly string[]): ToolCall {
  const patchText = ['*** Begin Patch', ...body, '*** End Patch'].join('\n')
  return {tool: 'patch', input: {patchText}}
}

export function skill(name: string): ToolCall {
  return {tool: 'skill', input: {id: name}}
}

/** Whether each call ran or failed, which a Policy's denial is. */
export function verdicts(outcomes: readonly Outcome[]) {
  return outcomes.map(outcome =>
    outcome.status === 'completed' ? 'ran' : 'failed'
  )
}

/** The text each failed call left, one per line. */
export function reasons(outcomes: readonly Outcome[]) {
  return outcomes
    .flatMap(outcome => (outcome.status === 'error' ? [outcome.message] : []))
    .join('\n')
}

/** The text each call that ran left, by call. */
export function texts(outcomes: readonly Outcome[]) {
  return outcomes.map(outcome =>
    outcome.status === 'completed' ? outcome.text : ''
  )
}

export interface ServedInput {
  readonly files?: Record<string, string>
  readonly options?: Record<string, unknown>
  readonly skills?: readonly string[]
  readonly model?: string
  readonly standIns?: readonly string[]
  readonly layer?: Layer.Layer<never>
  readonly context?: (context: PluginContext) => PluginContext
}

/** A project holding `files`, in an OpenCode with the Plugin loaded. */
export const served = Effect.fn('OpencodeCallsTest.served')(function* (
  input: ServedInput
) {
  const {files = {}, options, skills, model, standIns, layer, context} = input
  const directory = yield* Files.tempFolder
  yield* Effect.forEach(
    Object.entries(files),
    ([path, text]) => Files.writeText({path: `${directory}/${path}`, text}),
    {concurrency: 'unbounded', discard: true}
  )
  const script = scripted()
  const {opencode, logged} = yield* serve({
    directory,
    respond: script.respond,
    ...(options === undefined ? {} : {options}),
    ...(skills === undefined ? {} : {skills}),
    ...(model === undefined ? {} : {model}),
    ...(standIns === undefined ? {} : {standIns}),
    ...(layer === undefined ? {} : {layer}),
    ...(context === undefined ? {} : {context}),
  })
  function calls(list: readonly ToolCall[]) {
    return run({opencode, directory, script, calls: list})
  }
  function operatorLogs(): readonly Logged[] {
    return logged.filter(entry => entry.message.startsWith('operator: '))
  }
  return {directory, calls, operatorLogs, opencode}
})

export interface CommandLineInput {
  readonly check: string
  readonly directory: string
}

/** The first line `operator <check> --project <directory>` prints. */
export const commandLine = Effect.fn('OpencodeCallsTest.commandLine')(
  function* (input: CommandLineInput) {
    const {check, directory} = input
    const ran = yield* Subprocess.run({
      cmd: [
        'bun',
        `${PackageRoot.path}/src/cli.ts`,
        check,
        '--project',
        directory,
      ],
    })
    return ran.stdout.split('\n')[0] ?? ''
  }
)

export interface OutcomesInput extends ServedInput {
  readonly calls: readonly ToolCall[]
}

/** The outcome of each call, in one session of a new project. */
export const outcomes = Effect.fn('OpencodeCallsTest.outcomes')(function* (
  input: OutcomesInput
) {
  const {calls, ...rest} = input
  const {calls: runCalls} = yield* served(rest)
  const ran = yield* runCalls(calls)
  return ran.outcomes
})
