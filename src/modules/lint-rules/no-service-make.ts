import type {ESTree, Rule} from '@oxlint/plugins'

import {staticName} from './ast.ts'
import {serviceCallOf} from './context-service.ts'

/** The class a node sits in, or undefined at the top level. */
function enclosingClass(node: ESTree.Node) {
  for (
    let current: ESTree.Node | null = node.parent;
    current !== null;
    current = current.parent
  )
    if (
      current.type === 'ClassDeclaration' ||
      current.type === 'ClassExpression'
    )
      return current
  return undefined
}

export const noServiceMake: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Declare a service class with no options, and build its Layers over imported constructors.',
    },
    messages: {
      option:
        "Declare the service as `Context.Service<X, XShape>()(key)` with no options, and build each Layer as `Layer.effect(this, make)` over the constructor that `make.ts` exports, the form of Effect's `LLMS.md`. See the `deep-modules` skill, topic `effect.md`.",
      thisMake:
        'Pass the constructor that `make.ts` exports, as in `Layer.effect(this, make)`, since the class takes no `make` option. See the `deep-modules` skill, topic `effect.md`.',
    },
    schema: [],
  },
  create(context) {
    function checkOptions(node: ESTree.Class) {
      const options = serviceCallOf(node)?.arguments[1]
      if (options !== undefined)
        context.report({node: options, messageId: 'option'})
    }
    return {
      ClassDeclaration: checkOptions,
      ClassExpression: checkOptions,
      MemberExpression(node) {
        if (
          node.object.type !== 'ThisExpression' ||
          staticName(node.property, node.computed) !== 'make'
        )
          return
        const owner = enclosingClass(node)
        if (owner !== undefined && serviceCallOf(owner) !== undefined)
          context.report({node, messageId: 'thisMake'})
      },
    }
  },
}
