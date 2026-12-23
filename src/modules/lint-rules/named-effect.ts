import type {ESTree, Rule, SourceCode} from '@oxlint/plugins'

import {
  memberName,
  referencedBinding,
  staticName,
  unwrapExpression,
} from './ast.ts'

function reactImport(source: SourceCode, input: ESTree.Node) {
  const definition = referencedBinding(source, unwrapExpression(input))?.defs[0]
  const declaration = definition?.parent
  return declaration?.type === 'ImportDeclaration' &&
    declaration.source.value === 'react' &&
    declaration.importKind !== 'type'
    ? definition?.node
    : undefined
}

function isReactEffect(source: SourceCode, input: ESTree.Node) {
  const callee = unwrapExpression(input)
  if (callee.type === 'MemberExpression') {
    if (memberName(callee) !== 'useEffect') return false
    const specifier = reactImport(source, callee.object)
    if (specifier?.type === 'ImportSpecifier')
      return (
        specifier.importKind !== 'type' &&
        staticName(specifier.imported, false) === 'default'
      )
    return (
      specifier?.type === 'ImportDefaultSpecifier' ||
      specifier?.type === 'ImportNamespaceSpecifier'
    )
  }
  const specifier = reactImport(source, callee)
  return (
    specifier?.type === 'ImportSpecifier' &&
    specifier.importKind !== 'type' &&
    staticName(specifier.imported, false) === 'useEffect'
  )
}

export const namedEffect: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Use a named function expression for an inline React effect.',
    },
    messages: {
      anonymous:
        'Is this effect necessary? If it is, use a named function expression that says what it synchronises. See the `react-best-practices` skill, topic `effects.md`.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression({callee, arguments: [argument]}) {
        if (argument === undefined) return
        const callback = unwrapExpression(argument)
        if (
          (callback.type === 'ArrowFunctionExpression' ||
            (callback.type === 'FunctionExpression' && callback.id === null)) &&
          isReactEffect(context.sourceCode, callee)
        )
          context.report({node: callback, messageId: 'anonymous'})
      },
    }
  },
}
