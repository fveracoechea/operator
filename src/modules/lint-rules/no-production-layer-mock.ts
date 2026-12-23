import type {Rule} from '@oxlint/plugins'

import {effectPath} from './effect-imports.ts'

export const noProductionLayerMock: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Keep partial Layer mocks in tests and dedicated fixtures.',
    },
    messages: {
      partial:
        '`Layer.mock` leaves missing methods unimplemented. Build a complete adapter here, or move the partial mock to a test or dedicated fixture. See the `deep-modules` skill, topic `effect.md`.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression({callee}) {
        const path = effectPath(context.sourceCode, callee)
        if (path?.length === 2 && path[0] === 'Layer' && path[1] === 'mock')
          context.report({node: callee, messageId: 'partial'})
      },
    }
  },
}
