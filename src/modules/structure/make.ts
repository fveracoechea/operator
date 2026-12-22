import type {Finding} from '../check/main.ts'
import type {ProjectLayout} from '../lint-rules/main.ts'
import type {ProjectRoot, SettingsFlags} from '../project/main.ts'
import type {StructureShape} from './main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {Check} from '../check/main.ts'
import {LintRules} from '../lint-rules/main.ts'
import {Oxlint} from '../oxlint/main.ts'
import {Project} from '../project/main.ts'
import {ShellCommands} from '../shell-commands/main.ts'
import {ProjectNotFound} from './errors.ts'
import {cycleFindings} from './module-cycle.ts'
import {nameFindings} from './module-name.ts'
import {entryFindings, placementFindings} from './module-tree.ts'
import {StructureSettings} from './schemas.ts'
import {Stylesheet} from './stylesheet.ts'

/** A flag left undefined is no flag, so the `package.json` value stands. */
export type StructureFlags = SettingsFlags<typeof StructureSettings>

/**
 * The whole project, or only `paths`, the files one edit touched, absolute or
 * relative to the root, so a large repo does not pay for a walk on each edit.
 */
export interface StructureCheckInput {
  readonly root: ProjectRoot
  readonly paths?: readonly string[]
  readonly flags?: StructureFlags
}

interface WalkInput {
  readonly root: string
  readonly folder: string
}

interface FileInput {
  readonly root: ProjectRoot
  readonly file: string
}

interface TestInput {
  readonly root: ProjectRoot
  readonly settings: StructureSettings
  readonly test: string
}

interface LayoutInput {
  readonly root: ProjectRoot
  readonly layout: ProjectLayout
  readonly files: readonly string[]
}

interface ToolConfig {
  readonly tool: string
  readonly files: readonly string[]
  readonly key: string
}

/** The tool configs that must exclude `.claude/`, and the key that says so. */
const TOOL_CONFIGS: readonly ToolConfig[] = [
  {tool: 'oxlint', files: Oxlint.configFiles, key: 'ignorePatterns'},
  {
    tool: 'oxfmt',
    files: ['.oxfmtrc.json', '.oxfmtrc.jsonc', 'oxfmt.config.ts'],
    key: 'ignorePatterns',
  },
  {
    tool: 'knip',
    files: [
      'knip.json',
      'knip.jsonc',
      '.knip.json',
      '.knip.jsonc',
      'knip.ts',
      'knip.config.ts',
    ],
    key: 'ignore',
  },
]

const MANIFEST = 'package.json'

function isSkippedFolder(name: string) {
  return name.startsWith('.') || name === 'node_modules'
}

/**
 * A path the whole-project walk reaches, so a check of one edit skips what CI
 * skips.
 */
function isWalked(path: string) {
  return !path
    .split('/')
    .slice(0, -1)
    .some(name => isSkippedFolder(name))
}

function isToolConfig(file: string) {
  return (
    file === MANIFEST || TOOL_CONFIGS.some(entry => entry.files.includes(file))
  )
}

function folderOf(path: string) {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '.' : path.slice(0, slash)
}

/**
 * A pattern excludes `.claude` with or without a leading `./` or `**\/`, and a
 * trailing `/` or `/**`.
 */
function excludesClaude(pattern: unknown) {
  if (typeof pattern !== 'string') return false
  const bare = pattern
    .replace(/^\.\//u, '')
    .replace(/^\*\*\//u, '')
    .replace(/\/(?:\*\*)?$/u, '')
  return bare === '.claude'
}

function patternsIn(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return value
  return value === undefined ? [] : [value]
}

/**
 * Every file under the root, skipping dot folders and `node_modules`, which a
 * `Bun.Glob` scan cannot prune before it descends.
 */
const walk = Effect.fnUntraced(function* (
  input: WalkInput
): Effect.fn.Return<readonly string[]> {
  const {root, folder} = input
  const entries = yield* Files.entries(
    folder === '' ? root : `${root}/${folder}`
  )
  const found = yield* Effect.forEach(
    entries,
    entry => {
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`
      if (entry.isFolder)
        return isSkippedFolder(entry.name)
          ? Effect.succeed([])
          : walk({root, folder: path})
      return Effect.succeed(entry.isFile ? [path] : [])
    },
    {concurrency: 'unbounded'}
  )
  return found.flat()
})

const BESIDE_UNIT =
  'No unit sits beside this test. Name it `<unit>.test.ts` beside `<unit>.ts`, or `<unit>.<variant>.test.ts` for a second suite of one unit. A suite with no single unit, such as a route-level suite, goes in `operator.structure.exempt`.'

const stylesheetFindings = Effect.fnUntraced(function* (input: FileInput) {
  const {root, file} = input
  const text = yield* Files.readText(`${root}/${file}`)
  if (Option.isNone(text)) return []
  return Stylesheet.bareClassesWithoutReason(text.value).map(
    (bare): Finding => ({
      file,
      line: bare.line,
      rule: 'stylesheet-class-reason',
      message: `\`${bare.selector}\` is a bare class with no comment right above it. Say in a comment why it cannot be a utility, or make it one with \`@utility\`.`,
    })
  )
})

/**
 * The checks of the `settings.operator` Layout, which see the whole project, so
 * only a run over every file makes them.
 */
const layoutFindings = Effect.fnUntraced(function* (input: LayoutInput) {
  const {root, layout} = input
  const files = input.files.map(file => `${root}/${file}`)
  const owners = LintRules.layout.owners({layout, files})
  const tree = {root, layout, files, owners}
  const [cycles, names] = yield* Effect.all(
    [cycleFindings(tree), nameFindings(tree)],
    {concurrency: 'unbounded'}
  )
  return [
    ...entryFindings(tree),
    ...placementFindings(tree),
    ...cycles,
    ...names,
  ]
})

export const make = Effect.gen(function* () {
  const project = yield* Project
  const shell = yield* ShellCommands
  const oxlint = yield* Oxlint

  const testFindings = Effect.fnUntraced(function* (input: TestInput) {
    const {root, settings, test} = input
    const units = yield* project.unitsOfTest(test)
    if (units.length === 0) return []
    if (settings.exempt.some(glob => new Bun.Glob(glob).match(test))) return []
    const findings: Finding[] = []
    if (folderOf(test) === settings.sourceRoot)
      findings.push({
        file: test,
        rule: 'test-outside-source-root',
        message: `A test never sits in \`${settings.sourceRoot}/\` itself. Move it beside the unit it covers, and a shared harness into a folder of its own, such as \`${settings.sourceRoot}/test/\`.`,
      })
    const beside = yield* Effect.forEach(
      units,
      unit => Files.exists(`${root}/${unit}`),
      {concurrency: 'unbounded'}
    )
    if (!beside.includes(true))
      findings.push({
        file: test,
        rule: 'test-beside-unit',
        message: BESIDE_UNIT,
      })
    return findings
  })

  const toolConfigIn = Effect.fnUntraced(function* (input: FileInput) {
    const {root, file} = input
    if (file === MANIFEST) {
      const knip = yield* project.toolConfig({root, file, key: 'knip'})
      if (knip === undefined) return Option.none()
      const ignore =
        typeof knip === 'object' && knip !== null && 'ignore' in knip
          ? knip.ignore
          : undefined
      return Option.some({tool: 'knip', key: 'ignore', value: ignore})
    }
    const entry = TOOL_CONFIGS.find(item => item.files.includes(file))
    if (entry === undefined) return Option.none()
    const value = yield* project.toolConfig({root, file, key: entry.key})
    return Option.some({tool: entry.tool, key: entry.key, value})
  })

  const toolConfigFindings = Effect.fnUntraced(function* (input: FileInput) {
    const {file} = input
    const found = yield* toolConfigIn(input).pipe(Effect.result)
    if (found._tag === 'Failure')
      return [
        {
          file,
          rule: 'tool-excludes-claude',
          message: `Could not read this config to check it: ${found.failure.message}`,
        } satisfies Finding,
      ]
    if (Option.isNone(found.success)) return []
    const {tool, key, value} = found.success.value
    if (patternsIn(value).some(pattern => excludesClaude(pattern))) return []
    return [
      {
        file,
        rule: 'tool-excludes-claude',
        message: `${tool} walks \`.claude/\`, which holds synced skills and worktree copies, not this project's code. Add \`'.claude/**'\` to its \`${key}\`.`,
      } satisfies Finding,
    ]
  })

  const testScriptFindings = Effect.fnUntraced(function* (root: ProjectRoot) {
    const scripts = yield* project.testScripts(root)
    if (Option.isNone(scripts)) return []
    const roots = yield* shell.bunTestRoots(scripts.value.test)
    if (roots.length === 0) return []
    const list = roots.map(item => `\`${item}\``).join(', ')
    const named =
      roots.length === 1 ? `root ${list} here stops` : `roots ${list} here stop`
    const them = roots.length === 1 ? 'it' : 'them'
    return [
      {
        file: MANIFEST,
        rule: 'test-script-no-roots',
        message: `\`bun test\` runs a file that matches any path filter, so the ${named} \`bun run test <file>\` from narrowing to one file. Drop ${them}: \`bun test\` finds every test file on its own.`,
      } satisfies Finding,
    ]
  })

  const check = Effect.fn('Structure.check')(function* (
    input: StructureCheckInput
  ) {
    const {root, paths, flags = {}} = input
    if (paths === undefined && !(yield* Files.isFolder(root)))
      return yield* new ProjectNotFound({root})
    const settings = yield* project.settings({
      root,
      key: 'structure',
      schema: StructureSettings,
      flags,
    })
    const files =
      paths === undefined
        ? yield* walk({root, folder: ''})
        : [...new Set(paths.map(path => Files.relative({root, path})))].filter(
            path => isWalked(path)
          )
    const configs = files.filter(file => isToolConfig(file))
    const layout =
      paths === undefined
        ? yield* oxlint
            .layout({root})
            .pipe(
              Effect.catchTag(
                'Project.ConfigUnreadable',
                () => Effect.succeedNone
              )
            )
        : Option.none()
    const groups = yield* Effect.all(
      [
        ...Option.match(layout, {
          onNone: () => [],
          onSome: found => [layoutFindings({root, layout: found, files})],
        }),
        ...files.map(test => testFindings({root, settings, test})),
        ...configs.map(file => toolConfigFindings({root, file})),
        ...(configs.includes(MANIFEST) ? [testScriptFindings(root)] : []),
        ...(files.includes(settings.stylesheet)
          ? [stylesheetFindings({root, file: settings.stylesheet})]
          : []),
      ],
      {concurrency: 'unbounded'}
    )
    const off: readonly string[] = settings.off
    return Check.sorted(
      groups.flat().filter(finding => !off.includes(finding.rule))
    )
  })

  return {check} satisfies StructureShape
})
