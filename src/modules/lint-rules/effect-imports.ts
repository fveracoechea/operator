import type {ESTree, SourceCode} from '@oxlint/plugins'

import {bindingForReference, memberName, unwrapExpression} from './ast.ts'

type Node = ESTree.Node

const PACKAGE = 'effect'

export function importedEffectPath(node: Node): string[] | undefined {
  if (
    node.type !== 'ImportSpecifier' &&
    node.type !== 'ImportNamespaceSpecifier'
  )
    return undefined
  const declaration = node.parent
  if (
    declaration.type !== 'ImportDeclaration' ||
    declaration.importKind === 'type'
  )
    return undefined
  const from = declaration.source.value
  if (from !== PACKAGE && !from.startsWith(`${PACKAGE}/`)) return undefined
  const base = from === PACKAGE ? [] : [from.slice(PACKAGE.length + 1)]
  if (node.type === 'ImportNamespaceSpecifier') return base
  if (node.importKind === 'type') return undefined
  return [
    ...base,
    node.imported.type === 'Identifier'
      ? node.imported.name
      : node.imported.value,
  ]
}

export function effectPath(
  source: SourceCode,
  input: Node
): string[] | undefined {
  const node = unwrapExpression(input)
  if (node.type === 'MemberExpression') {
    const name = memberName(node)
    const base = effectPath(source, node.object)
    return name !== undefined && base !== undefined
      ? [...base, name]
      : undefined
  }
  for (const definition of bindingForReference(source, node)?.defs ?? []) {
    const path = importedEffectPath(definition.node)
    if (path !== undefined) return path
  }
  return undefined
}
