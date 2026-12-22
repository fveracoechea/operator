import type {Finding} from '../check/main.ts'
import type {HookDefinition, HookShape} from './main.ts'

import {Config, Console, Effect, Match, Option, Schema} from 'effect'

import {Check} from '../check/main.ts'
import {EditedPaths} from '../edited-paths/main.ts'
import {Git} from '../git/main.ts'
import {ProjectRoot} from '../project/main.ts'
import {Grants} from './grants.ts'
import {Decision, HookEvent, HookOutput} from './schemas.ts'
import {Directory} from './settings.ts'

export interface RunInput<E, R> {
  readonly hook: HookDefinition<E, R>
  readonly stdin: string
}

/** The files an edit tool touched, below the project root they are checked in. */
export interface EditedFiles {
  readonly root: ProjectRoot
  readonly paths: readonly string[]
}

export interface AfterEditInput<E, R> {
  readonly event: HookEvent
  readonly check: (
    input: EditedFiles
  ) => Effect.Effect<readonly Finding[], E, R>
}

const decodeEvent = Schema.decodeEffect(Schema.fromJsonString(HookEvent))

const encodeOutput = Schema.encodeEffect(Schema.fromJsonString(HookOutput))

const ClaudeProjectDir = Config.option(Config.String('CLAUDE_PROJECT_DIR'))

function outputOf(decision: Decision): HookOutput {
  return Match.valueTags(decision, {
    Deny: ({reason}) => ({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'deny' as const,
        permissionDecisionReason: reason,
      },
    }),
    Context: ({context}) => ({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse' as const,
        additionalContext: context,
      },
    }),
  })
}

export const make = Effect.gen(function* () {
  const git = yield* Git

  const decide = Effect.fnUntraced(function* <E, R>(input: RunInput<E, R>) {
    const {hook, stdin} = input
    const event = yield* decodeEvent(stdin).pipe(Effect.option)
    if (Option.isNone(event)) {
      yield* Console.error(`${hook.name}: stdin is not a hook event, allowing`)
      return Option.none<Decision>()
    }
    return yield* hook.run(event.value).pipe(
      Effect.catch(error =>
        Console.error(
          `${hook.name}: could not run, allowing: ${String(error)}`
        ).pipe(Effect.as(Option.none<Decision>()))
      ),
      Effect.catchDefect(defect =>
        Console.error(
          `${hook.name}: could not run, allowing: ${String(defect)}`
        ).pipe(Effect.as(Option.none<Decision>()))
      )
    )
  })

  const run = Effect.fn('Hook.run')(function* <E, R>(input: RunInput<E, R>) {
    const decision = yield* decide(input)
    if (Option.isNone(decision)) return
    const line = yield* encodeOutput(outputOf(decision.value)).pipe(
      Effect.orDie
    )
    yield* Console.log(line)
  })

  const projectRoot = Effect.gen(function* () {
    const named = yield* ClaudeProjectDir.pipe(Effect.orDie)
    if (Option.isSome(named)) return named.value
    const directory = yield* Directory
    return yield* git
      .topLevel({cwd: directory})
      .pipe(Effect.orElseSucceed(() => directory))
  })

  const afterEdit = Effect.fn('Hook.afterEdit')(function* <E, R>(
    input: AfterEditInput<E, R>
  ) {
    const {event, check} = input
    if (event.hook_event_name !== 'PostToolUse') return Option.none<Decision>()
    const paths = EditedPaths.claudeCode(event)
    if (paths.length === 0) return Option.none<Decision>()
    const folder = yield* projectRoot
    const root = ProjectRoot.make(folder)
    const findings = yield* check({root, paths})
    if (findings.length === 0) return Option.none<Decision>()
    return Option.some(
      Decision.cases.Context.make({context: Check.lines(findings)})
    )
  })

  return {run, projectRoot, afterEdit, ...Grants} satisfies HookShape
})
