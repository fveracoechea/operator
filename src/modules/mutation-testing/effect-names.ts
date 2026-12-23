import type {Ignorer, NodePath} from '@stryker-mutator/api/ignore'
import type {ValuePlugin} from '@stryker-mutator/api/plugin'

import {PluginKind, declareValuePlugin} from '@stryker-mutator/api/plugin'

/** The part of a Babel node this ignorer reads. */
interface AstNode {
  readonly type: string
  readonly name?: string
  readonly computed?: boolean
  readonly object?: AstNode
  readonly property?: AstNode
  readonly callee?: AstNode
  readonly arguments?: readonly AstNode[]
}

/** The part of a Babel `NodePath` this ignorer reads. */
interface AstPath {
  readonly node: AstNode
  readonly parent?: AstNode | null
  readonly key?: string | number | null
  readonly listKey?: string
}

/** Stryker types a path as an empty interface, though it is Babel's `NodePath`. */
function isAstPath(path: NodePath): path is AstPath {
  return 'node' in path
}

const REASON =
  'An Effect name: only tracing and the service registry read the first argument of Effect.fn and the key of Context.Service or Context.Reference.'

interface IsMemberInput {
  readonly node: AstNode | undefined
  readonly namespace: string
  readonly member: string
}

/** Whether a node is `namespace.member`, such as `Effect.fn`, by name only. */
function isMember(input: IsMemberInput) {
  const {node, namespace, member} = input
  return (
    node?.type === 'MemberExpression' &&
    node.computed !== true &&
    node.object?.type === 'Identifier' &&
    node.object.name === namespace &&
    node.property?.type === 'Identifier' &&
    node.property.name === member
  )
}

/**
 * Whether a call names an Effect span or service, as `Effect.fn`,
 * `Context.Reference` and both forms of `Context.Service` do.
 */
function namesEffect(call: AstNode) {
  const {callee} = call
  if (isMember({node: callee, namespace: 'Effect', member: 'fn'})) return true
  if (isMember({node: callee, namespace: 'Context', member: 'Reference'}))
    return true
  if (isMember({node: callee, namespace: 'Context', member: 'Service'}))
    return true
  return (
    callee?.type === 'CallExpression' &&
    isMember({node: callee.callee, namespace: 'Context', member: 'Service'})
  )
}

/**
 * Ignores the string that names an Effect span or service, which no test
 * should assert, and never an error tag, which `catchTag` and `Match` read.
 */
export const effectNames: Ignorer = {
  shouldIgnore(path) {
    if (!isAstPath(path)) return undefined
    const {node, parent, key, listKey} = path
    if (node.type !== 'StringLiteral' && node.type !== 'TemplateLiteral')
      return undefined
    if (listKey !== 'arguments' || key !== 0) return undefined
    if (parent?.type !== 'CallExpression' || !namesEffect(parent))
      return undefined
    return REASON
  },
}

export const strykerPlugins: ValuePlugin<PluginKind.Ignore>[] = [
  declareValuePlugin(PluginKind.Ignore, 'effect-names', effectNames),
]
