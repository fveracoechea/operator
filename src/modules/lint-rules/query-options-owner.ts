import type {ProjectLayout} from './module-layout.ts'
import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {dirname, join} from 'node:path'

import {bindingOf, memberName, resolveLocalValue} from './ast.ts'
import {
  fileOf,
  isModuleEntry,
  layoutOf,
  resolveImport,
} from './module-layout.ts'

type Node = ESTree.Node

const GROUPS = ['queryOptions', 'mutationOptions']

/** The folder or file stem that holds a feature's query and mutation options. */
const GROUP_PATH = 'query-options'

/** The leftmost name of a member chain: `Options` in `Options.queryOptions`. */
function rootName(node: Node): Node {
  return node.type === 'MemberExpression' ? rootName(node.object) : node
}

/** The import specifier that a name in this file came from. */
function importedFrom(context: Context, node: Node) {
  for (const definition of bindingOf(context.sourceCode, node)?.defs ?? []) {
    const specifier = definition.node
    if (
      (specifier.type === 'ImportSpecifier' ||
        specifier.type === 'ImportNamespaceSpecifier' ||
        specifier.type === 'ImportDefaultSpecifier') &&
      specifier.parent.type === 'ImportDeclaration'
    )
      return specifier.parent.source.value
  }
  return undefined
}

/** The groups an interface object exposes, by name, where a spread hides all. */
function exposedGroups(object: ESTree.ObjectExpression) {
  const groups = new Map<string, Node>()
  for (const item of object.properties) {
    const name = item.type === 'Property' ? memberName(item) : undefined
    if (item.type !== 'Property' || name === undefined) groups.clear()
    else groups.set(name, item.value)
  }
  return groups
}

/** The values a file exports from its own statements. */
function exportedValues(program: ESTree.Program) {
  return program.body.flatMap(statement => {
    if (
      statement.type !== 'ExportNamedDeclaration' ||
      statement.exportKind === 'type'
    )
      return []
    const declared =
      statement.declaration?.type === 'VariableDeclaration'
        ? statement.declaration.declarations.flatMap(item =>
            item.init === null ? [] : [item.init]
          )
        : []
    const listed =
      statement.source === null
        ? statement.specifiers.flatMap(item =>
            item.exportKind === 'type' ? [] : [item.local]
          )
        : []
    return [...declared, ...listed]
  })
}

/**
 * Whether a group's value comes from the module's own group file, or
 * undefined when the rule cannot tell, such as for a call's result.
 */
function fromGroup(context: Context, layout: ProjectLayout, input: Node) {
  const value = resolveLocalValue(context.sourceCode, input)
  if (value.type === 'ObjectExpression') return false
  if (value.type !== 'Identifier' && value.type !== 'MemberExpression')
    return undefined
  const specifier = importedFrom(context, rootName(value))
  if (specifier === undefined) return undefined
  const importer = fileOf(context)
  const target = resolveImport({layout, importer, specifier})
  const folder = join(dirname(importer), GROUP_PATH)
  return (
    target !== undefined &&
    (target.replace(/\.[jt]sx?$/u, '') === folder ||
      layout.objectEntries.some(entry => target === join(folder, entry)))
  )
}

export const queryOptionsOwner: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Expose a feature's query and mutation options from its own `query-options` group.",
    },
    messages: {
      owner:
        "Import `{{group}}` from the module's own `query-options.ts`, or `query-options/main.ts` once the group has a second file, so one group owns the keys, the cache policy and the invalidation. See the `deep-modules` skill, topic `sub-modules.md`.",
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    if (!isModuleEntry(layout, fileOf(context))) return {}
    return {
      Program(program) {
        for (const value of exportedValues(program)) {
          const object = resolveLocalValue(context.sourceCode, value)
          if (object.type !== 'ObjectExpression') continue
          for (const [group, node] of exposedGroups(object))
            if (
              GROUPS.includes(group) &&
              fromGroup(context, layout, node) === false
            )
              context.report({node, messageId: 'owner', data: {group}})
        }
      },
    }
  },
}
