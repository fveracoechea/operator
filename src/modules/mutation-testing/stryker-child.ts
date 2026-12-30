import type {ChildRun, StrykerOutcome} from './schemas.ts'
import type {Stryker} from '@stryker-mutator/core'

import {Schema} from 'effect'
import {relative} from 'node:path'

import {listenOnLoopback} from './loopback.ts'
import {ChildRunJson} from './schemas.ts'

/** The ignorer of Effect span and service names, which is always on. */
const EFFECT_NAMES = `${import.meta.dir}/effect-names.ts`

/** Under the project's `node_modules`, so a run writes nothing git tracks. */
const CACHE = 'node_modules/.cache/operator-mutate'

const FOCUSED_EXCLUSIONS = [
  'ArrayDeclaration',
  'ArrowFunction',
  'CallExpression',
  'MethodExpression',
  'ObjectLiteral',
  'OptionalChaining',
  'Regex',
  'StringLiteral',
]

/** @see https://github.com/stryker-mutator/stryker-js/blob/v10.1.1/packages/core/src/config/config-file-formats.ts */
const CONFIG_FILES = ['', '.'].flatMap(prefix =>
  ['conf', 'config'].flatMap(suffix =>
    ['json', 'js', 'mjs', 'cjs'].map(
      extension => `${prefix}stryker.${suffix}.${extension}`
    )
  )
)

const ConfigExclusions = Schema.Struct({
  mutator: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Struct({
        excludedMutations: Schema.String.pipe(Schema.Array, Schema.optionalKey),
      }),
    ])
  ),
})

const ConfigModule = Schema.Struct({default: ConfigExclusions})

async function readConfig(name: string) {
  if (name.endsWith('.json')) {
    const config: unknown = await Bun.file(name).json()
    return Schema.decodeUnknownSync(ConfigExclusions)(config)
  }
  const module: unknown = await import(
    Bun.pathToFileURL(`${process.cwd()}/${name}`).href
  )
  return Schema.decodeUnknownSync(ConfigModule)(module).default
}

async function focusedOptions(): Promise<
  ConstructorParameters<typeof Stryker>[0]
> {
  const present = await Promise.all(
    CONFIG_FILES.map(async name => Bun.file(name).exists())
  )
  const configFile = CONFIG_FILES.find((_, index) => present[index])
  if (configFile === undefined)
    return {mutator: {excludedMutations: FOCUSED_EXCLUSIONS}}
  const {mutator} = await readConfig(configFile)
  const exclusions =
    typeof mutator === 'object' ? (mutator.excludedMutations ?? []) : []
  return {
    configFile,
    mutator: {
      excludedMutations: [...new Set([...exclusions, ...FOCUSED_EXCLUSIONS])],
    },
  }
}

/**
 * The command runner, with incremental mode off, and a `tsconfigFile` that
 * names no file, so core skips its tsconfig rewrite, which cannot load
 * TypeScript 7.
 *
 * @see docs/adr/0012-mutation-testing-runs-the-project-test-script-on-beside-tests.md
 */
function options(run: ChildRun): ConstructorParameters<typeof Stryker>[0] {
  return {
    testRunner: 'command',
    commandRunner: {command: run.command},
    coverageAnalysis: 'off',
    concurrency: run.workers,
    mutate: [...run.mutate],
    ignorePatterns: [...run.ignorePatterns],
    reporters: [],
    incremental: false,
    tempDirName: CACHE,
    tsconfigFile: `${CACHE}/no-tsconfig.json`,
    appendPlugins: [EFFECT_NAMES],
    ignorers: ['effect-names'],
  }
}

/** Stryker throws a plain error here, so its text is the only signal. */
function failed(error: unknown): StrykerOutcome {
  const message = error instanceof Error ? error.message : String(error)
  return {
    _tag: 'Failed',
    testsFail: message.includes('failed tests in the initial test run'),
    message,
  }
}

/**
 * Runs Stryker in a process of its own, rooted at the project, since Stryker
 * reads `process.cwd()` and logs to stdout, and writes the outcome to a file.
 */
async function main(run: ChildRun): Promise<StrykerOutcome> {
  listenOnLoopback()
  const {Stryker: Runner} = await import('@stryker-mutator/core')
  try {
    const selection = run.selection === 'focused' ? await focusedOptions() : {}
    const results = await new Runner({
      ...options(run),
      ...selection,
    }).runMutationTest()
    return {
      _tag: 'Ran',
      mutants: results.map(mutant => ({
        file: relative(process.cwd(), mutant.fileName),
        start: mutant.location.start,
        end: mutant.location.end,
        mutator: mutant.mutatorName,
        replacement: mutant.replacement ?? '',
        status: mutant.status,
      })),
    }
  } catch (error) {
    return failed(error)
  }
}

if (import.meta.main) {
  const text = await Bun.file(process.argv[2] ?? '').text()
  const run = Schema.decodeSync(ChildRunJson)(text)
  await Bun.write(run.out, JSON.stringify(await main(run)))
}
