import type {ProjectLayout} from './module-layout.ts'
import type {Rule} from '@oxlint/plugins'

import {existsSync} from 'node:fs'
import {join} from 'node:path'

import {onImport} from './imports.ts'
import {
  fileOf,
  isTestFile,
  layoutOf,
  resolveImport,
  within,
} from './module-layout.ts'

const POINTER = 'See the `deep-modules` skill, topic `module-shape.md`.'

/** One import from `importer` to `target`, both absolute paths. */
interface CallerEdge {
  readonly layout: ProjectLayout
  readonly importer: string
  readonly target: string
}

/** The message for an import against the caller direction, if it is one. */
function violation(edge: CallerEdge) {
  const {layout, importer, target} = edge
  if (
    within(layout.workflowRoots, target) &&
    !layout.workflowCallers.includes(importer)
  )
    return 'workflow'
  if (!within(layout.callerRoots, target)) return undefined
  if (within(layout.moduleRoots, importer)) return 'module'
  if (within(layout.callerRoots, importer)) return 'caller'
  return undefined
}

/**
 * The index file a bare import of a caller or Workflow root names, since such
 * an import resolves to a file beside the folder that does not exist.
 */
function rootIndex(layout: ProjectLayout, target: string) {
  const root = [...layout.callerRoots, ...layout.workflowRoots].find(
    folder => target === `${folder}.ts`
  )
  return root === undefined || existsSync(target)
    ? target
    : join(root, 'index.ts')
}

export const callerImports: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep callers at the top of the import graph, with Workflows imported only by their entries.',
    },
    messages: {
      module: `A module never imports a caller, such as \`{{specifier}}\`, because callers import modules. Move what both need into the module. ${POINTER}`,
      caller: `A caller never imports another caller, such as \`{{specifier}}\`. Move what both need into a module, and let the export target pass one caller to the other. ${POINTER}`,
      workflow: `Only the entries that \`workflowCallers\` in \`settings.operator\` lists import a Workflow, such as \`{{specifier}}\`, and pass it to the Command or tool that runs it. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    const importer = fileOf(context)
    if (isTestFile(importer) || within(layout.exclusions, importer)) return {}
    return onImport(context, (node, specifier) => {
      const resolved = resolveImport({layout, importer, specifier})
      const target =
        resolved === undefined ? undefined : rootIndex(layout, resolved)
      const messageId =
        target === undefined ? undefined : violation({layout, importer, target})
      if (messageId !== undefined)
        context.report({node, messageId, data: {specifier}})
    })
  },
}
