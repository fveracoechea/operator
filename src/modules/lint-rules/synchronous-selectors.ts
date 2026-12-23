import type {ProjectLayout} from './module-layout.ts'
import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {dirname, relative, sep} from 'node:path'

import {bindingOf, resolveLocalValue} from './ast.ts'
import {
  fileOf,
  layoutOf,
  outsideModules,
  stem,
  within,
} from './module-layout.ts'
import {isProductionFile} from './ownership.ts'

type Node = ESTree.Node

type FunctionNode = Extract<
  Node,
  {
    type:
      | 'FunctionDeclaration'
      | 'FunctionExpression'
      | 'ArrowFunctionExpression'
  }
>

const POINTER = 'See the `deep-modules` skill, topic `sub-modules.md`.'

/** Whether a file is `selectors.ts` or sits in a `selectors/` folder. */
function isSelectorFile(layout: ProjectLayout, file: string) {
  if (!isProductionFile(file) || outsideModules(layout, file)) return false
  const names = layout.selectorSubmodules
  if (names.includes(stem(file))) return within(layout.moduleRoots, file)
  return layout.moduleRoots.some(root => {
    const folders = relative(root, dirname(file)).split(sep)
    return folders[0] !== '..' && folders.some(name => names.includes(name))
  })
}

function isFunction(node: Node): node is FunctionNode {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  )
}

/** The function a value names, through `const` aliases and declarations. */
function functionOf(context: Context, input: Node) {
  const value = resolveLocalValue(context.sourceCode, input)
  if (isFunction(value)) return value
  const declared = bindingOf(context.sourceCode, value)?.defs.find(
    definition => definition.type === 'FunctionName'
  )?.node
  return declared !== undefined && isFunction(declared) ? declared : undefined
}

function isPromiseName(name: ESTree.TSTypeName) {
  return (
    (name.type === 'Identifier' && name.name === 'Promise') ||
    (name.type === 'TSQualifiedName' &&
      name.left.type === 'Identifier' &&
      name.left.name === 'globalThis' &&
      name.right.name === 'Promise')
  )
}

/** Whether a type annotation promises a `Promise`, also inside a union. */
function isPromiseType(node: Node): boolean {
  if (node.type === 'TSTypeReference') return isPromiseName(node.typeName)
  if (node.type === 'TSTypeAnnotation' || node.type === 'TSParenthesizedType')
    return isPromiseType(node.typeAnnotation)
  if (node.type === 'TSUnionType' || node.type === 'TSIntersectionType')
    return node.types.some(type => isPromiseType(type))
  if (node.type === 'TSFunctionType') return isPromiseType(node.returnType)
  return false
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value
}

/** The children of a node, without its parent. */
function childrenOf(node: Node) {
  return Object.entries(node).flatMap(([key, value]: [string, unknown]) => {
    if (key === 'parent') return []
    if (Array.isArray(value)) return value.filter(item => isNode(item))
    return isNode(value) ? [value] : []
  })
}

/** What a function returns, from its expression body or its `return`s. */
function returnedValues(fn: FunctionNode): Node[] {
  const {body} = fn
  if (body === null) return []
  if (body.type !== 'BlockStatement') return [body]
  const found: Node[] = []
  const pending: Node[] = [body]
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.type === 'ReturnStatement' && node.argument !== null)
      found.push(node.argument)
    if (node === body || !isFunction(node)) pending.push(...childrenOf(node))
  }
  return found
}

function isAsync(fn: FunctionNode) {
  return (
    fn.async ||
    (fn.returnType !== null &&
      fn.returnType !== undefined &&
      isPromiseType(fn.returnType))
  )
}

/** Whether a function, or a function it returns, is asynchronous. */
function isAsyncSelector(
  context: Context,
  fn: FunctionNode,
  seen = new Set<FunctionNode>()
): boolean {
  if (isAsync(fn)) return true
  seen.add(fn)
  return returnedValues(fn).some(value => {
    const inner = functionOf(context, value)
    return (
      inner !== undefined &&
      !seen.has(inner) &&
      isAsyncSelector(context, inner, seen)
    )
  })
}

/** Whether a selector takes no parameter and returns a function. */
function isWrapper(context: Context, fn: FunctionNode) {
  return (
    fn.params.length === 0 &&
    returnedValues(fn).some(value => functionOf(context, value) !== undefined)
  )
}

/** Each exported value of a file, with the node to report it on. */
function exportsOf(statement: ESTree.Statement | ESTree.Directive) {
  if (statement.type === 'ExportDefaultDeclaration')
    return [statement.declaration]
  if (
    statement.type !== 'ExportNamedDeclaration' ||
    statement.exportKind === 'type'
  )
    return []
  const {declaration} = statement
  if (declaration?.type === 'FunctionDeclaration') return [declaration]
  if (declaration?.type === 'VariableDeclaration')
    return declaration.declarations.flatMap(item =>
      item.init === null ? [] : [item.init]
    )
  if (statement.source !== null) return []
  return statement.specifiers.flatMap(item =>
    item.exportKind === 'type' ? [] : [item.local]
  )
}

export const synchronousSelectors: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep a selector synchronous, and give a higher-order selector a parameter.',
    },
    messages: {
      asynchronous: `A selector is synchronous and does no IO, and so is any function it returns: drop the \`async\`, the \`await\` and the \`Promise\` return type, and load the data in a query. ${POINTER}`,
      wrapper: `A selector with no parameter that returns a function hides nothing, so take the data as the parameter, or a value that is not the data. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    if (!isSelectorFile(layoutOf(context), fileOf(context))) return {}
    return {
      Program(program) {
        for (const node of program.body.flatMap(item => exportsOf(item))) {
          const fn = functionOf(context, node)
          if (fn === undefined) continue
          if (isAsyncSelector(context, fn))
            context.report({node, messageId: 'asynchronous'})
          else if (isWrapper(context, fn))
            context.report({node, messageId: 'wrapper'})
        }
      },
    }
  },
}
