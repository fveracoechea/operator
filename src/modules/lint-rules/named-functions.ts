import type {ESTree} from '@oxlint/plugins'

import {staticName} from './ast.ts'

/** A function with a body, written as a declaration, an expression or an arrow. */
export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression

const EFFECT_FN = new Set(['fn', 'fnUntraced'])

/** Whether a callee reaches `Effect.fn` or `Effect.fnUntraced`. */
function isEffectFn(node: ESTree.Node) {
  return (
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'Effect' &&
    EFFECT_FN.has(staticName(node.property, node.computed) ?? '')
  )
}

/**
 * Whether a function is the body of `Effect.fn('name')(body)` or
 * `Effect.fn(body)`, the one call argument the one-parameter standard counts.
 */
function isEffectFnBody(fn: FunctionNode) {
  const {parent} = fn
  if (parent.type !== 'CallExpression' || parent.arguments[0] !== fn)
    return false
  const {callee} = parent
  return (
    isEffectFn(callee) ||
    (callee.type === 'CallExpression' && isEffectFn(callee.callee))
  )
}

/**
 * Whether an object literal is written inline as a call argument, an array
 * element or a returned value, directly, inside another object literal or
 * under `satisfies` or `as`, as in `serve({fetch(req) {}} satisfies Options)`.
 */
function isInlineObject(object: ESTree.ObjectExpression) {
  let node: ESTree.Node = object
  while (
    node.parent.type === 'Property' &&
    node.parent.parent.type === 'ObjectExpression'
  )
    node = node.parent.parent
  while (
    node.parent.type === 'TSSatisfiesExpression' ||
    node.parent.type === 'TSAsExpression' ||
    node.parent.type === 'ParenthesizedExpression'
  )
    node = node.parent
  const {parent} = node
  if (parent.type === 'ArrayExpression' || parent.type === 'ReturnStatement')
    return true
  if (parent.type === 'ArrowFunctionExpression' && parent.body === node)
    return true
  return (
    (parent.type === 'CallExpression' || parent.type === 'NewExpression') &&
    parent.arguments.some(argument => argument === node)
  )
}

/**
 * The name a named function goes by, or undefined for an inline callback,
 * which the one-parameter standard exempts: a declaration, a function bound to
 * a variable, an object-literal method that is not a call argument, an array
 * element or a returned value, and the `Effect.fn` body count.
 */
export function namedFunction(fn: FunctionNode): string | undefined {
  if (fn.type === 'FunctionDeclaration') return fn.id?.name ?? 'default'
  const {parent} = fn
  if (parent.type === 'VariableDeclarator' && parent.init === fn)
    return parent.id.type === 'Identifier' ? parent.id.name : 'variable'
  if (
    parent.type === 'Property' &&
    parent.value === fn &&
    parent.parent.type === 'ObjectExpression' &&
    !isInlineObject(parent.parent)
  )
    return staticName(parent.key, parent.computed) ?? 'method'
  return isEffectFnBody(fn) ? 'fn' : undefined
}
