import type {FunctionNode} from './named-functions.ts'
import type {ESTree, Rule} from '@oxlint/plugins'

import {namedFunction} from './named-functions.ts'

/** Whether an interface member is a method, in either signature form. */
function isMethod(member: ESTree.Node) {
  return (
    member.type === 'TSMethodSignature' ||
    (member.type === 'TSPropertySignature' &&
      member.typeAnnotation?.typeAnnotation.type === 'TSFunctionType')
  )
}

/** Whether an interface body belongs to an interface named `<Module>Shape`. */
function isShape(body: ESTree.TSInterfaceBody) {
  const {parent} = body
  return (
    parent.type === 'TSInterfaceDeclaration' && parent.id.name.endsWith('Shape')
  )
}

/** Whether a node is one of a function's parameters. */
function isParamOf(fn: FunctionNode, node: ESTree.Node) {
  return fn.params.some(param => param === node)
}

/**
 * Whether an object type literal sits in a `*Shape` method or a named
 * function's parameter, judged at the outermost literal so a nested one is
 * reported once.
 */
function isInlineInSignature(literal: ESTree.TSTypeLiteral) {
  let child: ESTree.Node = literal
  let {parent} = literal
  while (parent.type !== 'TSTypeLiteral' && parent.type !== 'Program') {
    if (parent.type === 'TSInterfaceBody')
      return isShape(parent) && isMethod(child)
    if (
      parent.type === 'FunctionDeclaration' ||
      parent.type === 'FunctionExpression' ||
      parent.type === 'ArrowFunctionExpression'
    )
      return isParamOf(parent, child) && namedFunction(parent) !== undefined
    child = parent
    ;({parent} = parent)
  }
  return false
}

export const noInlineObjectType: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Name each object type in a Shape method or a named parameter.',
    },
    messages: {
      inline:
        "Declare this object type as a named interface beside its function, such as `MergeBaseInput` or `MergeBaseResult`, and re-export it from the module's entry when it is public. See the `deep-modules` skill, topic `interface-design.md`.",
    },
    schema: [],
  },
  create(context) {
    return {
      TSTypeLiteral(node) {
        if (isInlineInSignature(node))
          context.report({node, messageId: 'inline'})
      },
    }
  },
}
