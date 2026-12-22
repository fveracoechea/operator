import type {ESTree} from '@oxlint/plugins'

import {staticName} from './ast.ts'

/** Whether a callee is `Context.Service`. */
function isContextService(node: ESTree.Node) {
  return (
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'Context' &&
    staticName(node.property, node.computed) === 'Service'
  )
}

/**
 * The `(key, options)` call of a class declared with
 * `Context.Service<X, XShape>()(key)`, or undefined for any other class.
 */
export function serviceCallOf(node: ESTree.Class) {
  const {superClass} = node
  return superClass?.type === 'CallExpression' &&
    superClass.callee.type === 'CallExpression' &&
    isContextService(superClass.callee.callee)
    ? superClass
    : undefined
}
