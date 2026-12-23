import type {Plugin} from '@opencode/plugin'
import type {ManagedRuntime} from 'effect'

import {Effect, Option, Schema} from 'effect'

import {Adr} from './modules/adr/main.ts'
import {Check} from './modules/check/main.ts'
import {CodeStyle} from './modules/code-style/main.ts'
import {EditedPaths} from './modules/edited-paths/main.ts'
import {ProjectRoot} from './modules/project/main.ts'
import {ShellCommands} from './modules/shell-commands/main.ts'
import {Structure} from './modules/structure/main.ts'

const SHELL_POLICIES = [
  'block-prettier',
  'bun-only',
  'bun-run-test',
  'no-co-authored-by',
] as const

type ShellPolicy = (typeof SHELL_POLICIES)[number]

/**
 * OpenCode splits a command that writes a message file and then commits with
 * it, so these Policies read the commands as one text.
 */
const WHOLE_TEXT_POLICIES: ReadonlySet<ShellPolicy> = new Set([
  'no-co-authored-by',
])

const CHECK_POLICIES = ['structure', 'code-style'] as const

type CheckPolicy = (typeof CHECK_POLICIES)[number]

/** The Policy names of the README table, which `options.disable` takes. */
const POLICIES = [...SHELL_POLICIES, 'adr-gate', ...CHECK_POLICIES] as const

/**
 * A name `options.disable` still accepts for a Policy the Plugin no longer
 * has, so a list that names it keeps turning off the other names in it.
 */
const RETIRED = 'format-on-save'

const RETIRED_NOTE =
  "format-on-save is gone from the plugin; set OpenCode's formatter config instead, as https://github.com/fveracoechea/operator/blob/main/docs/opencode-setup.md sets out"

const decodeDisable = Schema.decodeUnknownOption(
  Schema.Array(Schema.Literals([...POLICIES, RETIRED]))
)

const encodeJson = Schema.encodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
)

function jsonOf(value: unknown) {
  return Option.getOrElse(encodeJson(value), () => String(value))
}

/**
 * The Policies `options.disable` turns off, where a value the Plugin cannot
 * read turns none off, so a typo never silently drops a gate.
 */
const disabledPolicies = Effect.fn('OpencodeServer.disabledPolicies')(
  function* (options: Plugin.Context['options']) {
    const {disable} = options
    if (disable === undefined) return new Set<string>()
    const names = decodeDisable(disable)
    if (Option.isNone(names)) {
      yield* Effect.logWarning(
        `operator: options.disable must be an array of ${POLICIES.join(', ')}; got ${jsonOf(disable)}, so every policy stays on`
      )
      return new Set<string>()
    }
    if (names.value.includes(RETIRED))
      yield* Effect.logInfo(`operator: ${RETIRED_NOTE}`)
    return new Set<string>(names.value)
  }
)

interface ShellDenialInput {
  readonly commands: readonly string[]
  readonly root: string
  readonly policies: readonly ShellPolicy[]
}

/** The first reason a shell Policy that is on denies one of the commands. */
const shellDenial = Effect.fn('OpencodeServer.shellDenial')(function* (
  input: ShellDenialInput
) {
  const {commands, root, policies} = input
  const shell = yield* ShellCommands
  const checks = {
    'block-prettier': shell.prettier,
    'bun-only': shell.packageManager,
    'bun-run-test': (command: string) => shell.bunTest({command, root}),
    'no-co-authored-by': (command: string) =>
      shell.coAuthoredBy({command, root}),
  } satisfies Record<ShellPolicy, typeof shell.prettier>
  const perCommand = policies.filter(name => !WHOLE_TEXT_POLICIES.has(name))
  const wholeText = policies.filter(name => WHOLE_TEXT_POLICIES.has(name))
  for (const command of commands)
    for (const policy of perCommand) {
      const reason = yield* checks[policy](command)
      if (Option.isSome(reason)) return reason
    }
  for (const policy of wholeText) {
    const reason = yield* checks[policy](commands.join('\n'))
    if (Option.isSome(reason)) return reason
  }
  return Option.none<string>()
})

/**
 * The input of a `skill` call, whose output on OpenCode 2.5.1 no longer names
 * the skill, so a completed call's `id` is the skill it loaded.
 */
const decodeSkillCall = Schema.decodeUnknownOption(
  Schema.Struct({id: Schema.String})
)

interface FindingsInput {
  readonly call: {
    readonly tool: string
    readonly input: unknown
    readonly output: unknown
  }
  readonly root: string
  readonly policies: readonly CheckPolicy[]
}

/**
 * The findings of each check Policy that is on, as the text to add to the tool
 * result, where a check that cannot run or dies is logged and a call whose
 * arguments are not the shape operator supports dies, with every check off too,
 * so an upstream change fails at one place.
 */
const findings = Effect.fn('OpencodeServer.findings')(function* (
  input: FindingsInput
) {
  const {call, root, policies} = input
  const paths = yield* Effect.fromResult(EditedPaths.opencode(call)).pipe(
    Effect.orDie
  )
  if (paths.length === 0) return ''
  const checks = {structure: yield* Structure, 'code-style': yield* CodeStyle}
  const reports = yield* Effect.forEach(
    policies,
    policy =>
      checks[policy].check({root: ProjectRoot.make(root), paths}).pipe(
        Effect.map(found => Check.lines(found)),
        Effect.catch(error =>
          Effect.as(
            Effect.logWarning(
              `operator: ${policy}: could not check: ${error.message}`
            ),
            ''
          )
        ),
        Effect.catchDefect(defect =>
          Effect.as(
            Effect.logWarning(
              `operator: ${policy}: could not check: ${String(defect)}`
            ),
            ''
          )
        )
      ),
    {concurrency: 'unbounded'}
  )
  return reports
    .flatMap(lines => (lines === '' ? [] : [`\n\n${lines}`]))
    .join('')
})

type Completed = Extract<
  Parameters<Parameters<Plugin.Context['tool']['hook']>[1]>[0],
  {status: 'completed'}
>

/**
 * The result with `text` added after what the agent already reads, which is
 * the output as JSON when the result has no content of its own.
 */
function appended(result: Completed['result'], text: string) {
  if (typeof result.content === 'string')
    return {...result, content: `${result.content}${text}`}
  const output =
    typeof result.output === 'string' ? result.output : jsonOf(result.output)
  const shown =
    result.content !== undefined && result.content.length > 0
      ? result.content
      : [{type: 'text' as const, text: output}]
  return {...result, content: [...shown, {type: 'text' as const, text}]}
}

interface PluginInput {
  readonly context: Plugin.Context
  readonly runtime: ManagedRuntime.ManagedRuntime<
    ShellCommands | Adr | Structure | CodeStyle,
    unknown
  >
}

/**
 * Applies every Policy that `options.disable` leaves on: the shell Policies
 * and `adr-gate` deny in permission evaluation, which a configured `deny`
 * skips, and `structure` and `code-style` add their findings to a successful
 * edit, with relative paths resolved against the location directory, and an
 * `adr` grant kept in memory until its session is deleted or the Plugin
 * unloads, so a restart asks for the skill again.
 */
export async function applyPolicies(input: PluginInput) {
  const {context, runtime} = input
  const disabled = await runtime.runPromise(disabledPolicies(context.options))
  const shell = SHELL_POLICIES.filter(name => !disabled.has(name))
  const adrGate = !disabled.has('adr-gate')
  const checks = CHECK_POLICIES.filter(name => !disabled.has(name))
  const root = context.location.directory
  const grants = new Set<string>()

  if (shell.length > 0 || adrGate)
    await context.permission.hook('evaluate', async event => {
      const denial = Effect.gen(function* () {
        if (event.action === 'shell')
          return yield* shellDenial({
            commands: event.resources,
            root,
            policies: shell,
          })
        if (event.action !== 'edit' || !adrGate || grants.has(event.sessionID))
          return Option.none<string>()
        const adr = yield* Adr
        return yield* adr.gate({root, paths: event.resources})
      })
      const reason = await runtime.runPromise(denial)
      if (Option.isNone(reason)) return
      event.effect = 'deny'
      event.message = reason.value
    })

  if (adrGate || checks.length > 0)
    await context.tool.hook('execute.after', async event => {
      if (event.status !== 'completed') return
      if (event.tool === 'skill') {
        const loaded = decodeSkillCall(event.input)
        if (Option.isNone(loaded))
          await runtime.runPromise(
            Effect.logWarning(
              `operator: adr-gate: a skill call's input names no skill: ${jsonOf(event.input)}, so it grants nothing`
            )
          )
        if (
          Option.isSome(loaded) &&
          loaded.value.id === Adr.skill &&
          event.sessionID !== ''
        )
          grants.add(event.sessionID)
        return
      }
      const {tool, result} = event
      const args: unknown = event.input
      const output: unknown = result.output
      const call = {tool, input: args, output}
      const added = await runtime.runPromise(
        findings({call, root, policies: checks})
      )
      if (added !== '') event.result = appended(result, added)
    })

  const events = new AbortController()
  if (adrGate)
    void (async () => {
      const stream = context.event.subscribe({
        types: ['session.deleted'],
        signal: events.signal,
      })
      for await (const event of stream) grants.delete(event.data.sessionID)
    })().catch(async (error: unknown) => {
      if (events.signal.aborted) return
      await runtime.runPromise(
        Effect.logWarning('operator: session.deleted: stopped listening', error)
      )
    })
  return () => {
    events.abort()
    grants.clear()
  }
}
