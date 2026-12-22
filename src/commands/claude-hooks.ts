import type {HookDefinition} from '../modules/hook/main.ts'

import {Console, Effect, Option, Schema, Stdio, Stream} from 'effect'
import {Argument, Command} from 'effect/cli'

import {PackageRoot} from '../lib/package-root.ts'
import {Hook} from '../modules/hook/main.ts'

/** A group with no matcher drops the key, since `JSON.stringify` omits it. */
interface Group {
  readonly matcher: string | undefined
  readonly hooks: readonly {
    readonly type: 'command'
    readonly command: string
  }[]
}

const encodeFragment = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Unknown, {space: 2})
)

interface FragmentInput {
  readonly hook: HookDefinition<unknown, unknown>
  readonly launcher: string
}

/** The `settings.json` fragment that wires one Hook in a Consumer Project. */
function fragment(input: FragmentInput) {
  const {hook, launcher} = input
  const hooks = [
    {
      type: 'command' as const,
      command: `${launcher} claude-hooks ${hook.name}`,
    },
  ]
  const events: Record<string, Group[]> = {}
  for (const {event, matcher} of hook.wiring) {
    events[event] ??= []
    events[event].push({matcher, hooks})
  }
  return encodeFragment({hooks: events}).pipe(Effect.orDie)
}

const stdinText = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio
  return yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString)
}).pipe(Effect.orDie)

/** The Hooks in the order `list` prints them. */
export interface ClaudeHooksInput<R> {
  readonly hooks: readonly HookDefinition<unknown, R>[]
}

/**
 * `operator claude-hooks`: runs one Hook on the event on stdin and exits 0
 * whatever it decides, or lists every Hook with its `settings.json` fragment.
 */
export function claudeHooks<R>(input: ClaudeHooksInput<R>) {
  const {hooks} = input

  const list = Effect.gen(function* () {
    const version = yield* PackageRoot.version
    const launcher = `bunx @fveracoechea/operator@${version}`
    for (const hook of hooks) {
      const text = yield* fragment({hook, launcher})
      yield* Console.log(`${hook.name}\n  ${hook.summary}`)
      yield* Console.log(`${text}\n`)
    }
  })

  const runHook = Effect.fnUntraced(function* (
    hook: HookDefinition<unknown, R>
  ) {
    const stdin = yield* stdinText
    const service = yield* Hook
    yield* service.run({hook, stdin})
  })

  return Command.make(
    'claude-hooks',
    {
      hook: Argument.ChoiceWithValue('hook', [
        ['list', Option.none<HookDefinition<unknown, R>>()],
        ...hooks.map(hook => [hook.name, Option.some(hook)] as const),
      ]).pipe(
        Argument.withDescription(
          `The Hook to run on the event on stdin, or list to print each Hook with its settings.json fragment. One of: list, ${hooks.map(hook => hook.name).join(', ')}`
        )
      ),
    },
    config => Option.match(config.hook, {onNone: () => list, onSome: runHook})
  ).pipe(Command.withDescription('Run one Claude Code Hook, or list them'))
}
