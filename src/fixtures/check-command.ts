import type {Command} from 'effect/cli'

import {Effect, Schema} from 'effect'
import {Command as Cli} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {Files} from '../lib/files.ts'

/** A throwaway project holding `files`, removed with the test's Scope. */
export const project = Effect.fn('CheckCommandTest.project')(function* (
  files: Readonly<Record<string, string>>
) {
  const root = yield* Files.tempFolder
  for (const [path, text] of Object.entries(files))
    yield* Files.writeText({path: `${root}/${path}`, text})
  return root
})

const Oxlintrc = Schema.Struct({
  ignorePatterns: Schema.Array(Schema.String),
  settings: Schema.Record(Schema.String, Schema.Unknown),
})

export interface LayoutProjectInput {
  readonly layout?: object
  readonly files: Readonly<Record<string, string>>
}

/**
 * A project whose `.oxlintrc.json` sets `settings.operator` to `layout`, or no
 * settings when none is given.
 */
export const layoutProject = Effect.fn('CheckCommandTest.layoutProject')(
  function* (input: LayoutProjectInput) {
    const {layout, files} = input
    const root = yield* project(files)
    yield* Files.writeJson({
      path: `${root}/.oxlintrc.json`,
      schema: Oxlintrc,
      value: {
        ignorePatterns: ['.claude/**'],
        settings: layout === undefined ? {} : {operator: layout},
      },
    })
    return root
  }
)

export interface RunInput<N extends string, I, CI, E, R> {
  readonly command: Command.Command<N, I, CI, E, R>
  readonly argv: readonly string[]
}

/** Runs the Command on `argv`, the way `operator <name> <argv>` does. */
export const run = Effect.fn('CheckCommandTest.run')(function* <
  N extends string,
  I,
  CI,
  E,
  R,
>(input: RunInput<N, I, CI, E, R>) {
  yield* Cli.runWith(input.command, {version: 'test'})(input.argv)
})

/** What the run printed on stdout, one `Console.log` per line. */
export const stdout = Effect.fn('CheckCommandTest.stdout')(function* () {
  const lines = yield* TestConsole.logLines
  return `${lines.join('\n')}\n`
})

/** One line of a check's report: its `file[:line]: rule` and its message. */
export interface FindingLine {
  readonly head: string
  readonly message: string
}

/** Each finding line the Command printed, whatever its exit code. */
export const findings = Effect.fn('CheckCommandTest.findings')(function* <
  N extends string,
  I,
  CI,
  E,
  R,
>(input: RunInput<N, I, CI, E, R>) {
  yield* run(input).pipe(Effect.ignore)
  const text = yield* stdout()
  const [lines = ''] = text.split('\n\n')
  return lines
    .split('\n')
    .filter(line => line.includes(': '))
    .map((line): FindingLine => {
      const parts = line.split(': ')
      return {
        head: parts.slice(0, 2).join(': '),
        message: parts.slice(2).join(': '),
      }
    })
})

export interface RuleLinesInput {
  readonly lines: readonly FindingLine[]
  readonly rule: string
}

/** The finding lines of one rule. */
export function ofRule(input: RuleLinesInput) {
  const {lines, rule} = input
  return lines.filter(line => line.head.endsWith(`: ${rule}`))
}
