import {ShellWords} from './shell-words.ts'

/**
 * The `bun test` flags whose value may follow as its own word, so `--bail 3`
 * reads `3` as a path.
 */
const FLAGS_WITH_VALUE = new Set([
  '--timeout',
  '--rerun-each',
  '--retry',
  '--seed',
  '--coverage-reporter',
  '--coverage-dir',
  '-t',
  '--test-name-pattern',
  '--reporter',
  '--reporter-outfile',
  '--max-concurrency',
  '--path-ignore-patterns',
  '--parallel-delay',
  '--shard',
  '--timings',
  '-r',
  '--preload',
  '-c',
  '--config',
  '--cwd',
  '--env-file',
  '--tsconfig-override',
  '-d',
  '--define',
  '-l',
  '--loader',
  '--conditions',
  '--main-fields',
  '--extension-order',
])

const REDIRECT = /[<>]/u

/** A redirect such as `>` or `2>` that takes the next word as its target. */
const REDIRECT_BEFORE_TARGET = /[<>]$/u

/**
 * The words after `bun test`, where `bunx` may stand before `bun`, flags and
 * their values may stand between `bun` and `test`, and `bun scripts/test` runs
 * a file.
 */
function bunTestArguments(words: readonly string[]) {
  const start = words.findIndex(
    word => !ShellWords.isNotProgram(word) && ShellWords.leaf(word) !== 'bunx'
  )
  if (start === -1 || ShellWords.leaf(words[start] ?? '') !== 'bun')
    return undefined
  let subcommand = start + 1
  while ((words[subcommand] ?? '').startsWith('-'))
    subcommand += FLAGS_WITH_VALUE.has(words[subcommand] ?? '') ? 2 : 1
  return words[subcommand] === 'test' ? words.slice(subcommand + 1) : undefined
}

function positionals(args: readonly string[]) {
  const paths: string[] = []
  let afterDashes = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (REDIRECT.test(arg)) {
      if (REDIRECT_BEFORE_TARGET.test(arg)) index++
    } else if (afterDashes || !arg.startsWith('-')) paths.push(arg)
    else if (arg === '--') afterDashes = true
    else if (FLAGS_WITH_VALUE.has(arg)) index++
  }
  return paths
}

function runs(command: string) {
  return ShellWords.commandWords(command).some(
    words => bunTestArguments(words) !== undefined
  )
}

/**
 * The path roots a script passes to `bun test`, which keep `bun run test
 * <file>` from narrowing to one file.
 */
function roots(script: string) {
  return ShellWords.commandWords(script).flatMap(words => {
    const args = bunTestArguments(words)
    return args === undefined ? [] : positionals(args)
  })
}

export const BunTest = {runs, roots}
