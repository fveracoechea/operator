import type {Context, ESTree, SourceCode, Visitor} from '@oxlint/plugins'

import {bindingOf, memberName, resolveLocalValue} from './ast.ts'

type Node = ESTree.Node

/** Reports one import, with whether only its types are read. */
type ImportHandler = (
  source: Node,
  specifier: string,
  typeOnly: boolean
) => void

function isGlobal(source: SourceCode, node: Node, name: string) {
  return (
    node.type === 'Identifier' &&
    node.name === name &&
    (bindingOf(source, node)?.defs.length ?? 0) === 0
  )
}

function importedName(node: Node) {
  if (node.type !== 'ImportSpecifier') return undefined
  return node.imported.type === 'Identifier'
    ? node.imported.name
    : node.imported.value
}

function fromNodeModule(node: Node) {
  if (
    node.type !== 'ImportSpecifier' &&
    node.type !== 'ImportNamespaceSpecifier'
  )
    return false
  return (
    node.parent.type === 'ImportDeclaration' &&
    ['node:module', 'module'].includes(node.parent.source.value)
  )
}

/** Whether a callee is `createRequire` imported from `node:module`. */
function isCreateRequire(source: SourceCode, input: Node) {
  const value = resolveLocalValue(source, input)
  const namespaced =
    value.type === 'MemberExpression' && memberName(value) === 'createRequire'
  const identifier = namespaced ? value.object : value
  return (
    bindingOf(source, identifier)?.defs.some(
      definition =>
        fromNodeModule(definition.node) &&
        (namespaced
          ? definition.node.type === 'ImportNamespaceSpecifier'
          : importedName(definition.node) === 'createRequire')
    ) === true
  )
}

/** Whether a callee is `require`, `module.require` or a `createRequire` result. */
function isRequire(source: SourceCode, input: Node) {
  const node = resolveLocalValue(source, input)
  if (isGlobal(source, node, 'require')) return true
  if (node.type === 'MemberExpression')
    return (
      memberName(node) === 'require' && isGlobal(source, node.object, 'module')
    )
  return node.type === 'CallExpression' && isCreateRequire(source, node.callee)
}

/**
 * One visitor for every import form whose target is a string literal: static
 * and dynamic imports, re-exports, `import()` types, `import x = require()`
 * and `require` calls, so a rule about imports cannot miss a form.
 */
export function onImport(context: Context, handle: ImportHandler): Visitor {
  function literal(node: Node | null | undefined, typeOnly: boolean) {
    if (node?.type === 'Literal' && typeof node.value === 'string')
      handle(node, node.value, typeOnly)
  }
  return {
    ImportDeclaration(node) {
      literal(node.source, node.importKind === 'type')
    },
    ExportNamedDeclaration(node) {
      literal(node.source, node.exportKind === 'type')
    },
    ExportAllDeclaration(node) {
      literal(node.source, node.exportKind === 'type')
    },
    ImportExpression(node) {
      literal(node.source, false)
    },
    TSImportType(node) {
      literal(node.source, true)
    },
    TSExternalModuleReference(node) {
      literal(node.expression, false)
    },
    CallExpression(node) {
      const {callee} = node
      const source = context.sourceCode
      const resolves =
        callee.type === 'MemberExpression' &&
        memberName(callee) === 'resolve' &&
        isRequire(source, callee.object)
      if (resolves || isRequire(source, callee))
        literal(node.arguments[0], false)
    },
  }
}
