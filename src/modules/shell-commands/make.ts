import type {CommitInput} from './co-authored-by.ts'
import type {ShellCommandsShape} from './main.ts'

import {Effect, Option} from 'effect'

import {Project} from '../project/main.ts'
import {BunTest} from './bun-test.ts'
import {CoAuthoredBy} from './co-authored-by.ts'
import {ShellWords} from './shell-words.ts'

export interface BunTestInput {
  readonly command: string
  readonly root: string
}

/** `run` is here so a wrapped Prettier still reads as Prettier. */
const WRAPPERS = new Set([
  'npx',
  'bunx',
  'yarn',
  'pnpm',
  'dlx',
  'exec',
  'npm',
  'bun',
  'x',
  'run',
])

const NODE_PACKAGE_MANAGERS = new Set([
  'npm',
  'npx',
  'pnpm',
  'pnpx',
  'yarn',
  'corepack',
])

const PRETTIER_REASON =
  'This repo does not use Prettier. Format with `bun run fmt` (oxfmt) instead.'

function runsPrettier(command: string) {
  return ShellWords.programWords(command).some(
    words => words.find(word => !WRAPPERS.has(word)) === 'prettier'
  )
}

function nodePackageManagerOf(command: string) {
  return Option.fromUndefinedOr(
    ShellWords.programWords(command)
      .map(([program]) => program)
      .find(
        (program): program is string =>
          program !== undefined && NODE_PACKAGE_MANAGERS.has(program)
      )
  )
}

function codeList(words: readonly string[]) {
  const quoted = words.map(word => `\`${word}\``)
  const last = quoted.pop()
  return quoted.length > 0 ? `${quoted.join(', ')} and ${last}` : `${last}`
}

interface RootsWarningInput {
  readonly roots: readonly string[]
  readonly testFileNarrows: boolean
}

function rootsWarning(input: RootsWarningInput) {
  const {roots, testFileNarrows} = input
  const one = roots.length === 1
  const warning =
    `Its ${one ? 'root' : 'roots'} ${codeList(roots)} ${one ? 'matches' : 'match'} ` +
    `every file under ${one ? 'it' : 'them'}, so \`bun run test <file>\` still ` +
    `runs all of them: bun test runs a file that matches any path.`
  if (testFileNarrows)
    return `${warning} To run one file, use \`bun run test:file <file>\`.`
  return (
    `${warning} To run one file, drop the ${one ? 'root' : 'roots'} from the ` +
    `\`test\` script. bun test finds every test file by itself, and ` +
    `\`operator structure\` reports this as \`test-script-no-roots\`.`
  )
}

export const make = Effect.gen(function* () {
  const project = yield* Project

  const bunTest = Effect.fn('ShellCommands.bunTest')(function* (
    input: BunTestInput
  ) {
    const {command, root} = input
    if (!BunTest.runs(command)) return Option.none<string>()
    const scripts = yield* project.testScripts(root)
    return Option.map(scripts, ({test, testFile}) => {
      const roots = BunTest.roots(test)
      const reason =
        `\`bun test\` is not this project's test script. Run \`bun run test\`, ` +
        `which runs \`${test}\`. Every flag ${roots.length > 0 ? '' : 'and path '}` +
        `in it is one a bare \`bun test\` drops.`
      if (roots.length === 0) return reason
      const testFileNarrows = Option.exists(
        testFile,
        script => BunTest.roots(script).length === 0
      )
      return `${reason} ${rootsWarning({roots, testFileNarrows})}`
    })
  })

  return {
    prettier: (command: string) =>
      Effect.sync(() =>
        runsPrettier(command) ? Option.some(PRETTIER_REASON) : Option.none()
      ),
    packageManager: (command: string) =>
      Effect.sync(() =>
        Option.map(
          nodePackageManagerOf(command),
          manager =>
            `This project is Bun only: \`${manager}\` is not installed. Use \`bun install\`, \`bun add\`, \`bun run <script>\` and \`bunx <package>\` instead.`
        )
      ),
    bunTest,
    coAuthoredBy: Effect.fn('ShellCommands.coAuthoredBy')(function* (
      input: CommitInput
    ) {
      const writes = yield* CoAuthoredBy.writesTrailer(input)
      return writes ? Option.some(CoAuthoredBy.reason) : Option.none<string>()
    }),
    bunTestRoots: (script: string) => Effect.sync(() => BunTest.roots(script)),
  } satisfies ShellCommandsShape
})
