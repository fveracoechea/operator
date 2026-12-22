import type {Context} from '@oxlint/plugins'

import {Schema} from 'effect'
import {readFileSync, statSync} from 'node:fs'
import {basename, dirname, isAbsolute, relative, resolve, sep} from 'node:path'

import {Layout} from './schemas.ts'

const decodeLayout = Schema.decodeUnknownSync(Layout, {
  onExcessProperty: 'error',
})

/** The `settings.operator` Layout with every path made absolute. */
export interface ProjectLayout {
  readonly projectRoot: string
  readonly applicationRoots: readonly string[]
  readonly moduleRoots: readonly string[]
  readonly routesRoot: string
  readonly libraryRoots: readonly string[]
  readonly toolingRoots: readonly string[]
  readonly callerRoots: readonly string[]
  readonly workflowRoots: readonly string[]
  readonly workflowCallers: readonly string[]
  readonly aliases: readonly (readonly [string, string])[]
  readonly objectEntries: readonly string[]
  readonly schemaEntries: readonly string[]
  readonly frameworkEntries: readonly string[]
  readonly selectorSubmodules: readonly string[]
  readonly exclusions: readonly string[]
  readonly environmentEntries: readonly string[]
  readonly testScopes: readonly (readonly [string, string])[]
  readonly allowedFiles: readonly string[]
  readonly capabilities: readonly string[]
  readonly packageName: string | undefined
}

/** A decoded Layout and the folder its `projectRoot` is relative to. */
export interface LayoutInput {
  readonly layout: Layout
  readonly cwd: string
}

const Manifest = Schema.fromJsonString(
  Schema.Struct({name: Schema.optionalKey(Schema.String)})
)

function decodeSettings(settings: unknown) {
  try {
    return decodeLayout(settings ?? {})
  } catch (error) {
    throw new Error(
      `settings.operator in the oxlint config is invalid: ${String(error)}`,
      {cause: error}
    )
  }
}

function packageNameIn(projectRoot: string) {
  const manifest = resolve(projectRoot, 'package.json')
  if (statSync(manifest, {throwIfNoEntry: false})?.isFile() !== true)
    return undefined
  return Schema.decodeSync(Manifest)(readFileSync(manifest, 'utf8')).name
}

/** A decoded Layout with every path made absolute. */
export function projectLayout(input: LayoutInput): ProjectLayout {
  const {layout: settings, cwd} = input
  const projectRoot = resolve(cwd, settings.projectRoot)
  function absolute(path: string) {
    return resolve(projectRoot, path)
  }
  function all(paths: readonly string[]) {
    return paths.map(path => absolute(path))
  }
  return {
    ...settings,
    projectRoot,
    applicationRoots: all(settings.applicationRoots),
    moduleRoots: all(
      settings.moduleRoots ?? [settings.modulesRoot ?? 'src/modules']
    ),
    routesRoot: absolute(settings.routesRoot),
    libraryRoots: all(settings.libraryRoots),
    toolingRoots: all(settings.toolingRoots),
    callerRoots: all(settings.callerRoots),
    workflowRoots: all(settings.workflowRoots),
    workflowCallers: all(settings.workflowCallers),
    aliases: Object.entries(settings.aliases)
      .map(([alias, target]) => [alias, absolute(target)] as const)
      .toSorted(([a], [b]) => b.length - a.length),
    exclusions: all(settings.exclusions),
    environmentEntries: all(settings.environmentEntries),
    testScopes: Object.entries(settings.testScopes).map(
      ([scope, owner]) => [absolute(scope), absolute(owner)] as const
    ),
    allowedFiles: all(settings.allowedFiles),
    packageName: packageNameIn(projectRoot),
  }
}

/**
 * The project's Layout from `settings.operator`, which throws on an invalid or
 * unknown key, so a typo fails the lint run instead of turning a rule off.
 */
export function layoutOf(context: Context): ProjectLayout {
  return projectLayout({
    layout: decodeSettings(context.settings.operator),
    cwd: context.cwd,
  })
}

/** The linted file as an absolute path. */
export function fileOf(context: Context) {
  return resolve(context.cwd, context.filename)
}

/** Whether `path` is `root` or sits anywhere below it. */
export function contains(root: string, path: string) {
  return path === root || path.startsWith(`${root}${sep}`)
}

/** Whether `path` sits in any of `roots`. */
export function within(roots: readonly string[], path: string) {
  return roots.some(root => contains(root, path))
}

/** A file below one of the Layout's module roots. */
export interface ModulePath {
  readonly root: string
  readonly segments: readonly string[]
}

/**
 * The module root that holds `path`, with the folders and file name below it,
 * or undefined outside every module root.
 */
export function modulePathOf(
  layout: ProjectLayout,
  path: string
): ModulePath | undefined {
  const root = layout.moduleRoots.find(
    candidate => path !== candidate && contains(candidate, path)
  )
  if (root === undefined) return undefined
  return {root, segments: relative(root, path).split(sep)}
}

/** Whether a path is in the Layout's library or excluded from every rule. */
export function outsideModules(layout: ProjectLayout, path: string) {
  return within(layout.exclusions, path) || within(layout.libraryRoots, path)
}

/** Whether a file is the interface entry of a top-level module. */
export function isModuleEntry(layout: ProjectLayout, file: string) {
  if (outsideModules(layout, file)) return false
  return layout.moduleRoots.some(root => {
    const parts = relative(root, file).split(sep)
    return (
      parts.length === 2 &&
      parts[0] !== '..' &&
      layout.objectEntries.includes(parts[1] ?? '')
    )
  })
}

/** A test or spec file, which no ownership rule treats as production code. */
export function isTestFile(path: string) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(path)
}

const CODE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/u

/** A file's name with its code extension removed: `main.server`. */
export function stem(path: string) {
  return basename(path).replace(CODE_EXTENSION, '')
}

/**
 * One input to {@link resolveImport}, where `isFile` says whether a file
 * exists, and the disk answers when it is not given.
 */
export interface ImportInput {
  readonly layout: ProjectLayout
  readonly importer: string
  readonly specifier: string
  readonly isFile?: (path: string) => boolean
}

function aliasTarget(input: ImportInput) {
  const {layout, specifier} = input
  for (const [alias, target] of layout.aliases) {
    if (alias.endsWith('/') && specifier.startsWith(alias))
      return resolve(target, specifier.slice(alias.length))
    if (specifier === alias || specifier.startsWith(`${alias}/`))
      return resolve(target, specifier.slice(alias.length).replace(/^\//u, ''))
  }
  const {packageName} = layout
  if (packageName !== undefined && specifier.startsWith(`${packageName}/`))
    return resolve(layout.projectRoot, specifier.slice(packageName.length + 1))
  return undefined
}

function isFileOnDisk(path: string) {
  try {
    return statSync(path, {throwIfNoEntry: false})?.isFile() === true
  } catch {
    return false
  }
}

/**
 * The project file an import specifier reaches through a relative path, an
 * alias or the package's own name, with its extension, or undefined for a
 * package specifier.
 */
export function resolveImport(input: ImportInput): string | undefined {
  const {importer, specifier, isFile = isFileOnDisk} = input
  const target = specifier.startsWith('.')
    ? resolve(dirname(importer), specifier)
    : isAbsolute(specifier)
      ? specifier
      : aliasTarget(input)
  if (target === undefined) return undefined
  const bare = target.replace(CODE_EXTENSION, '')
  const found = [target, `${bare}.ts`, `${bare}.tsx`].find(path => isFile(path))
  if (found !== undefined) return found
  return CODE_EXTENSION.test(target) ? target : `${target}.ts`
}
