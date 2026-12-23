import {Schema} from 'effect'
import {mkdirSync, mkdtempSync, symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'

import {PackageRoot} from '../lib/package-root.ts'

/** The checkout under test, whichever folder `bun test` runs from. */
const repo = PackageRoot.path

export async function guidanceTopic(message: string | undefined) {
  const [, skill, topic] =
    /`([\w-]+)` skill, topic `([\w-]+\.md)`\.$/u.exec(message ?? '') ?? []
  if (skill === undefined || topic === undefined) return undefined
  const path = `${skill}/${topic}`
  return (await Bun.file(join(repo, '.agents/skills', path)).exists())
    ? path
    : undefined
}

const Diagnostic = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  filename: Schema.String,
  severity: Schema.String,
  labels: Schema.Array(
    Schema.Struct({
      span: Schema.Struct({
        offset: Schema.Finite,
        length: Schema.Finite,
        line: Schema.Finite,
        column: Schema.Finite,
      }),
    })
  ),
})
export type Diagnostic = typeof Diagnostic.Type

const Report = Schema.fromJsonString(
  Schema.Struct({diagnostics: Schema.Array(Diagnostic)})
)

/**
 * A Consumer Project's folder and its fixture files, the only paths `lint`
 * reads.
 */
export interface ConsumerProject {
  dir: string
  files: string[]
}

/** The `oxlint.config.ts` text and the fixture files of a Consumer Project. */
export interface ConsumerProjectInput {
  config: string
  files: Record<string, string>
}

/**
 * A Consumer Project with `@fveracoechea/operator` installed as a link to this
 * checkout, so oxlint resolves the shared config and the plugin by their
 * package names, the way a consumer does.
 */
export async function consumerProject(
  input: ConsumerProjectInput
): Promise<ConsumerProject> {
  const dir = mkdtempSync(join(tmpdir(), 'operator-lint-'))
  mkdirSync(join(dir, 'node_modules', '@fveracoechea'), {recursive: true})
  symlinkSync(
    join(repo, 'node_modules', 'oxlint'),
    join(dir, 'node_modules', 'oxlint')
  )
  symlinkSync(repo, join(dir, 'node_modules', '@fveracoechea', 'operator'))
  const files = {
    'package.json': '{"type": "module"}\n',
    'oxlint.config.ts': input.config,
    ...input.files,
  }
  await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      mkdirSync(dirname(join(dir, path)), {recursive: true})
      await Bun.write(join(dir, path), text)
    })
  )
  return {dir, files: Object.keys(input.files)}
}

/**
 * The real oxlint under Bun over the fixture files only, since oxlint would
 * otherwise walk into the linked package through `node_modules`.
 */
export async function lint(project: ConsumerProject): Promise<Diagnostic[]> {
  const {dir, files} = project
  const oxlint = join(dir, 'node_modules', 'oxlint', 'bin', 'oxlint')
  const proc = Bun.spawn(['bun', oxlint, '-f', 'json', ...files], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  try {
    return [...Schema.decodeSync(Report)(stdout).diagnostics]
  } catch (error) {
    throw new Error(`oxlint gave no report:\n${stdout}${stderr}`, {
      cause: error,
    })
  }
}

/** Each fixture file's text after `oxlint --fix`, by its path. */
export async function fix(
  project: ConsumerProject
): Promise<Record<string, string>> {
  const {dir, files} = project
  const oxlint = join(dir, 'node_modules', 'oxlint', 'bin', 'oxlint')
  const proc = Bun.spawn(['bun', oxlint, '--fix', ...files], {
    cwd: dir,
    stdout: 'ignore',
    stderr: 'pipe',
  })
  const [stderr, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (exitCode > 1) throw new Error(`oxlint --fix failed:\n${stderr}`)
  const texts = await Promise.all(
    files.map(async (file): Promise<[string, string]> => [
      file,
      await Bun.file(join(dir, file)).text(),
    ])
  )
  return Object.fromEntries(texts)
}

/** A Consumer Project's own settings, rules, overrides and extends. */
export interface OwnConfig {
  settings?: unknown
  rules?: Record<string, unknown>
  overrides?: unknown[]
  extends?: unknown[]
}

/**
 * An `oxlint.config.ts` that spreads the shared config the documented way,
 * with the project's own settings, rules, overrides and extends, when given,
 * after the shared ones.
 */
export function spreadConfig(own: OwnConfig = {}) {
  const lists = (['extends', 'overrides'] as const)
    .filter(key => own[key] !== undefined)
    .map(
      key =>
        `\n  ${key}: [...(oxlintConfig.${key} ?? []), ...${JSON.stringify(own[key])}],`
    )
    .join('')
  return `import {defineConfig} from 'oxlint'

import {oxlintConfig} from '@fveracoechea/operator/oxlint'

export default defineConfig({
  ...oxlintConfig,${lists}
  settings: ${JSON.stringify(own.settings ?? {})},
  rules: {...oxlintConfig.rules, ...${JSON.stringify(own.rules ?? {})}},
})
`
}

/**
 * The rule codes reported for one file in oxlint's order, or only one rule's
 * when given, so a fixture that also breaks another shared rule still reads
 * as one rule's test.
 */
export function codesFor(
  diagnostics: Diagnostic[],
  filename: string,
  code?: string
) {
  return diagnostics
    .filter(diagnostic => diagnostic.filename === filename)
    .map(diagnostic => diagnostic.code)
    .filter(found => code === undefined || found === code)
}

/** The messages reported for one file by one rule. */
export function messagesFor(
  diagnostics: Diagnostic[],
  filename: string,
  code: string
) {
  return diagnostics
    .filter(item => item.filename === filename && item.code === code)
    .map(item => item.message)
}
