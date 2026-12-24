import type {ProjectRoot} from '../project/main.ts'
import type {OxlintShape} from './main.ts'

import {Effect, Option, Predicate, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {Layout, LintRules} from '../lint-rules/main.ts'
import {Project} from '../project/main.ts'
import {Drift} from './drift.ts'
import {
  InvalidLayout,
  NoConfig,
  NotInstalled,
  PrintConfigFailed,
} from './errors.ts'
import {makeReleases} from './releases.ts'
import {OxlintRules, PrintedConfig} from './schemas.ts'
import {Versions} from './versions.ts'

export interface RulesInput {
  readonly root: ProjectRoot
}

export interface LayoutInput {
  readonly root: ProjectRoot
}

export interface VersionsInput {
  readonly root: ProjectRoot
}

interface PrintInput {
  readonly root: ProjectRoot
  readonly config: string
}

/** The configs oxlint reads, in the order this lookup picks one. */
export const CONFIG_FILES = [
  'oxlint.config.ts',
  '.oxlintrc.json',
  '.oxlintrc.jsonc',
] as const

const configIn = Effect.fnUntraced(function* (root: ProjectRoot) {
  for (const file of [...CONFIG_FILES, 'oxlint.config.effect.ts'])
    if (yield* Files.exists(`${root}/${file}`)) return file
  return yield* new NoConfig({root, files: CONFIG_FILES})
})

/**
 * Stock oxlint refuses a config that names the `effecttsgo` plugin, so a
 * project with `@effect/tsgo` prints its config through `effect-tsgo oxlint`.
 */
const runnerIn = Effect.fnUntraced(function* (root: ProjectRoot) {
  const oxlint = `${root}/node_modules/oxlint/bin/oxlint`
  if (!(yield* Files.exists(oxlint))) return yield* new NotInstalled({root})
  const effectTsgo = `${root}/node_modules/@effect/tsgo/dist/effect-tsgo.cjs`
  return (yield* Files.exists(effectTsgo)) ? [effectTsgo, 'oxlint'] : [oxlint]
})

/**
 * Runs oxlint under the running Bun with BUN_BE_BUN set, never through the
 * bin's node shebang, so a TypeScript config loads even inside OpenCode, whose
 * binary acts as Bun only with that variable. oxlint colors its errors when CI
 * or FORCE_COLOR is set, at any value, so neither reaches it, and a failure
 * reads the same in CI as on a laptop.
 */
const printConfig = Effect.fnUntraced(function* (input: PrintInput) {
  const {root, config} = input
  const runner = yield* runnerIn(root)
  const result = yield* Subprocess.run({
    cmd: [process.execPath, ...runner, '-c', config, '--print-config'],
    cwd: root,
    env: {BUN_BE_BUN: '1', CI: undefined, FORCE_COLOR: undefined},
  })
  const output = `${result.stdout}${result.stderr}`
    .trim()
    .replaceAll(/\s+/gu, ' ')
  if (result.exitCode !== 0) return yield* new PrintConfigFailed({output})
  return yield* Schema.decodeEffect(Schema.fromJsonString(PrintedConfig))(
    result.stdout
  ).pipe(Effect.mapError(() => new PrintConfigFailed({output})))
})

const decodeLayout = Schema.decodeUnknownEffect(Layout, {
  onExcessProperty: 'error',
})

export const make = Effect.gen(function* () {
  const project = yield* Project

  const rules = Effect.fn('Oxlint.rules')(function* (input: RulesInput) {
    const {root} = input
    const config = yield* configIn(root)
    const [printed, own] = yield* Effect.all(
      [
        printConfig({root, config}),
        project.toolConfig({root, file: config, key: 'rules'}),
      ],
      {concurrency: 'unbounded'}
    )
    return new OxlintRules({
      config,
      printed: printed.rules,
      own: typeof own === 'object' && own !== null ? {...own} : {},
      overrides: printed.overrides.map(override => ({
        files: [override.files].flat(),
        rules: override.rules ?? {},
      })),
    })
  })

  const layout = Effect.fn('Oxlint.layout')(function* (input: LayoutInput) {
    const {root} = input
    const config = yield* configIn(root).pipe(Effect.option)
    if (Option.isNone(config)) return Option.none()
    const settings = yield* project.toolConfig({
      root,
      file: config.value,
      key: 'settings',
    })
    if (!Predicate.hasProperty(settings, 'operator')) return Option.none()
    const decoded = yield* decodeLayout(settings.operator).pipe(
      Effect.mapError(
        error =>
          new InvalidLayout({config: config.value, reason: error.message})
      )
    )
    return Option.some(LintRules.layout.of({layout: decoded, cwd: root}))
  })

  const versions = Effect.fn('Oxlint.versions')(function* (
    input: VersionsInput
  ) {
    return yield* Versions.range(input.root)
  })

  const releases = yield* makeReleases

  return {rules, layout, versions, ...Drift, ...releases} satisfies OxlintShape
})
