import type {ProjectLayout} from './module-layout.ts'
import type {Owners} from './ownership.ts'
import type {ESTree, Rule, SourceCode, Variable} from '@oxlint/plugins'

import {basename, join} from 'node:path'

import {
  bindingOf,
  memberName,
  resolveLocalValue,
  unwrapExpression,
} from './ast.ts'
import {
  contains,
  fileOf,
  isTestFile,
  layoutOf,
  resolveImport,
  within,
} from './module-layout.ts'
import {isPrivateImport, ownerOf, ownersCache} from './ownership.ts'

type Node = ESTree.Node

const POINTER = 'See the `deep-modules` skill, topic `module-tests.md`.'

const MODULE_MOCKS = [
  'mock.module',
  'jest.mock',
  'jest.doMock',
  'vi.mock',
  'vi.doMock',
]

const TEST_RUNNERS = ['bun:test', 'vitest', '@jest/globals']

/** The mock objects Jest and Vitest also offer as globals. */
const RUNNER_GLOBALS = ['jest', 'vi']

/** The path below a test runner's package that an import binding names. */
function importedPath(node: Node): string[] | undefined {
  if (
    node.type !== 'ImportSpecifier' &&
    node.type !== 'ImportNamespaceSpecifier'
  )
    return undefined
  if (
    node.parent.type !== 'ImportDeclaration' ||
    !TEST_RUNNERS.includes(node.parent.source.value) ||
    node.parent.importKind === 'type'
  )
    return undefined
  if (node.type === 'ImportNamespaceSpecifier') return []
  if (node.importKind === 'type') return undefined
  return [
    node.imported.type === 'Identifier'
      ? node.imported.name
      : node.imported.value,
  ]
}

function destructuredKey(pattern: Node, name: string) {
  if (pattern.type !== 'ObjectPattern') return undefined
  for (const property of pattern.properties)
    if (
      property.type === 'Property' &&
      property.value.type === 'Identifier' &&
      property.value.name === name
    )
      return memberName(property)
  return undefined
}

/** One step of {@link bunPath}, with the bindings already followed. */
interface Tracing {
  readonly source: SourceCode
  readonly seen: Set<Variable>
}

function aliasPath(state: Tracing, declaration: Node, name: string) {
  if (
    declaration.type !== 'VariableDeclarator' ||
    declaration.parent.type !== 'VariableDeclaration' ||
    declaration.parent.kind !== 'const' ||
    declaration.init === null
  )
    return undefined
  const base = bunPath(state, declaration.init)
  if (declaration.id.type === 'Identifier') return base
  const key = destructuredKey(declaration.id, name)
  return key !== undefined && base !== undefined ? [...base, key] : undefined
}

/**
 * The path below a test runner's import or global that an expression reaches
 * through members and `const` aliases, so a local name never counts as a mock.
 */
function bunPath(state: Tracing, input: Node): string[] | undefined {
  const node = unwrapExpression(input)
  if (node.type === 'MemberExpression') {
    const name = memberName(node)
    const base = bunPath(state, node.object)
    return name !== undefined && base !== undefined
      ? [...base, name]
      : undefined
  }
  if (node.type !== 'Identifier') return undefined
  const binding = bindingOf(state.source, node)
  if (binding === undefined || binding.defs.length === 0)
    return RUNNER_GLOBALS.includes(node.name) ? [node.name] : undefined
  if (state.seen.has(binding)) return undefined
  state.seen.add(binding)
  for (const definition of binding.defs) {
    const path =
      importedPath(definition.node) ??
      aliasPath(state, definition.node, node.name)
    if (path !== undefined) return path
  }
  return undefined
}

function isModuleMock(source: SourceCode, callee: Node) {
  const path = bunPath({source, seen: new Set()}, callee)
  return path !== undefined && MODULE_MOCKS.includes(path.join('.'))
}

/** One mock from a test file, with the module it replaces. */
interface MockEdge {
  readonly layout: ProjectLayout
  readonly owners: Owners
  readonly file: string
  readonly target: string
}

/** The longest test scope holding a shared setup file, as a file of its owner. */
function testedFrom(layout: ProjectLayout, file: string) {
  const owner = layout.testScopes
    .filter(([scope]) => contains(scope, file))
    .toSorted(([a], [b]) => b.length - a.length)
    .at(0)?.[1]
  return owner === undefined ? file : join(owner, '__scope__.test.ts')
}

/**
 * Whether a mock replaces anything but another module's public entry: the
 * tested module, one of its sub-modules, a private file or a file no module
 * owns.
 */
function isForbidden(edge: MockEdge) {
  const {layout, owners, target} = edge
  const importer = testedFrom(layout, edge.file)
  const from = ownerOf(importer, owners)
  const to = ownerOf(target, owners)
  if (from !== undefined && to !== undefined && contains(from, to)) return true
  if (layout.environmentEntries.includes(target)) return false
  if (within(layout.exclusions, target) || to === undefined) return true
  const entries = [
    ...layout.objectEntries,
    ...layout.schemaEntries,
    ...layout.frameworkEntries,
  ]
  return (
    !entries.includes(basename(target)) ||
    isPrivateImport({layout, owners, importer, target})
  )
}

function staticSpecifier(source: SourceCode, argument: Node | undefined) {
  if (argument === undefined) return undefined
  const value = resolveLocalValue(source, argument)
  return value.type === 'Literal' && typeof value.value === 'string'
    ? value.value
    : undefined
}

export const publicCollaboratorMocks: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Mock only another module's public entry, and keep the tested module real.",
    },
    messages: {
      private: `Mock only another module's public entry, and keep the tested module and its sub-modules real, not \`{{specifier}}\`. ${POINTER}`,
      scope: `A module mock belongs in a test file, or in shared setup that \`testScopes\` in \`settings.operator\` ties to the module it tests. ${POINTER}`,
      unowned: `No module owns \`{{specifier}}\`, so mock another module's public entry, or list a file that any test may mock under \`environmentEntries\` in \`settings.operator\`. ${POINTER}`,
      unsupported: `Mock a static string, or a \`const\` that holds one, so the rule can check that the target is a public entry. ${POINTER}`,
    },
    schema: [],
  },
  createOnce(context) {
    const ownersOf = ownersCache()
    return {
      CallExpression(node) {
        const source = context.sourceCode
        if (!isModuleMock(source, node.callee)) return
        const layout = layoutOf(context)
        const file = fileOf(context)
        if (
          !isTestFile(file) &&
          !layout.testScopes.some(([scope]) => contains(scope, file))
        ) {
          context.report({node, messageId: 'scope'})
          return
        }
        const [argument] = node.arguments
        const specifier = staticSpecifier(source, argument)
        if (specifier === undefined) {
          context.report({node: argument ?? node, messageId: 'unsupported'})
          return
        }
        const target = resolveImport({layout, importer: file, specifier})
        const owners = ownersOf(layout)
        if (target !== undefined && isForbidden({layout, owners, file, target}))
          context.report({
            node: argument ?? node,
            messageId:
              ownerOf(target, owners) === undefined ? 'unowned' : 'private',
            data: {specifier},
          })
      },
    }
  },
}
