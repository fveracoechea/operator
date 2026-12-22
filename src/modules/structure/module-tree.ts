import type {Finding} from '../check/main.ts'
import type {Owners, ProjectLayout} from '../lint-rules/main.ts'

import {Files} from '../../lib/files.ts'
import {LintRules} from '../lint-rules/main.ts'

/** A project's Layout and every file its walk found, as absolute paths. */
export interface TreeInput {
  readonly root: string
  readonly layout: ProjectLayout
  readonly files: readonly string[]
  readonly owners: Owners
}

interface EntryInput {
  readonly entry: string
  readonly names: ReadonlySet<string>
}

/** Whether `path` is `root` or sits anywhere below it. */
export function contains(root: string, path: string) {
  return path === root || path.startsWith(`${root}/`)
}

function within(roots: readonly string[], path: string) {
  return roots.some(root => contains(root, path))
}

export function parentOf(path: string) {
  return path.slice(0, path.lastIndexOf('/'))
}

export function nameOf(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

const EXTENSION = /\.[cm]?[jt]sx?$/u

const TEST_SUFFIX = /\.test\.[cm]?[jt]sx?$/u

/**
 * A test of `entry` beside it: `main.test.ts`, `main.test.tsx` or
 * `main.<scenario>.test.ts`, unless a longer production stem, such as
 * `main.server.ts`, owns it.
 */
function hasTest(input: EntryInput) {
  const {entry, names} = input
  const stem = entry.replace(EXTENSION, '')
  const longer = [...names]
    .filter(name => LintRules.layout.isProductionFile(name))
    .map(name => name.replace(EXTENSION, ''))
    .filter(other => other.length > stem.length)
  return [...names].some(name => {
    if (!name.startsWith(`${stem}.`) || !TEST_SUFFIX.test(name)) return false
    const tested = name.replace(TEST_SUFFIX, '')
    return !longer.some(
      other => tested === other || tested.startsWith(`${other}.`)
    )
  })
}

const MODULE_SHAPE = 'See the deep-modules skill, `module-shape.md`.'

function filesByFolder(input: TreeInput) {
  const folders = new Map<string, Set<string>>()
  for (const file of input.files) {
    if (within(input.layout.exclusions, file)) continue
    const folder = parentOf(file)
    const names = folders.get(folder) ?? new Set()
    names.add(nameOf(file))
    folders.set(folder, names)
  }
  return folders
}

/**
 * `missing-entry` for an owner with code and no object or framework entry,
 * unless it holds only Schemas, and `missing-entry-test` for each entry with
 * no test beside it.
 */
export function entryFindings(input: TreeInput): Finding[] {
  const {root, layout, owners} = input
  const folders = filesByFolder(input)
  return [...owners].flatMap((owner): Finding[] => {
    const names = folders.get(owner) ?? new Set<string>()
    const entries = [
      ...layout.objectEntries,
      ...layout.frameworkEntries,
    ].filter(entry => names.has(entry))
    const code = [...names].filter(name =>
      LintRules.layout.isProductionFile(name)
    )
    const schemasOnly =
      code.length > 0 && code.every(name => layout.schemaEntries.includes(name))
    const folder = Files.relative({root, path: owner})
    const missing: Finding[] =
      entries.length === 0 && !schemasOnly
        ? [
            {
              file: `${folder}/${layout.objectEntries[0] ?? 'main.ts'}`,
              rule: 'missing-entry',
              message:
                code.length === 0
                  ? `This folder holds sub-modules and no entry file, so a caller outside it has no interface to import. Add \`${layout.objectEntries[0] ?? 'main.ts'}\` that exposes the sub-modules its callers need, or move each sub-module up to the module root. ${MODULE_SHAPE}`
                  : `This folder holds code and no entry file, so callers have no interface to import. Add \`${layout.objectEntries[0] ?? 'main.ts'}\` with the module's interface, or move the code into the module that owns it. ${MODULE_SHAPE}`,
            },
          ]
        : []
    const untested = entries
      .filter(entry => !hasTest({entry, names}))
      .map((entry): Finding => {
        const extension = EXTENSION.exec(entry)?.[0] ?? ''
        const stem = entry.slice(0, -extension.length)
        return {
          file: `${folder}/${stem}.test${extension}`,
          rule: 'missing-entry-test',
          message: `\`${entry}\` has no test beside it. Add \`${stem}.test${extension}\`, or \`${stem}.<scenario>.test${extension}\`, that calls the entry and checks what it does. See the deep-modules skill, \`module-tests.md\`.`,
        }
      })
    return [...missing, ...untested]
  })
}

function isPlaced(input: TreeInput, file: string) {
  const {layout, owners} = input
  return (
    within(
      [
        ...layout.libraryRoots,
        ...layout.toolingRoots,
        ...layout.callerRoots,
        ...layout.workflowRoots,
        layout.routesRoot,
      ],
      file
    ) ||
    [...layout.allowedFiles, ...layout.workflowCallers].includes(file) ||
    LintRules.layout.ownerOf(file, owners) !== undefined
  )
}

/**
 * `misplaced-file` for production code in an application or module root that
 * no module, library, caller, route or tooling root of the Layout holds.
 */
export function placementFindings(input: TreeInput): Finding[] {
  const {root, layout, files} = input
  const roots = [...layout.applicationRoots, ...layout.moduleRoots]
  return files
    .filter(
      file =>
        within(roots, file) &&
        !within(layout.exclusions, file) &&
        LintRules.layout.isProductionFile(nameOf(file)) &&
        !/\.config\.[cm]?tsx?$/u.test(file) &&
        !isPlaced(input, file)
    )
    .map(file => ({
      file: Files.relative({root, path: file}),
      rule: 'misplaced-file',
      message: within(layout.moduleRoots, file)
        ? `A file directly in a module root belongs to no module. Move it into the feature or capability folder that owns it. ${MODULE_SHAPE}`
        : `This file is in no module, library, caller, route or tooling root of the Layout. Move it into the module that owns it, or list it in \`allowedFiles\` under \`settings.operator\` when it is an entry such as a bin. ${MODULE_SHAPE}`,
    }))
}
