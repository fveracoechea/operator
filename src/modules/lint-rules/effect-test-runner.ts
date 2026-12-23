import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {staticName} from './ast.ts'

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u

function report(context: Context, node: ESTree.Node, runner: string) {
  context.report({node, messageId: 'runner', data: {runner}})
}

export const effectTestRunner: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Run a test Effect through `EffectTest`, which provides TestClock, TestConsole and a Scope.',
    },
    messages: {
      runner:
        '`{{runner}}` in a test runs the Effect without TestClock, TestConsole or a Scope. Run it with `EffectTest.run`, or `EffectTest.runLive` for real time, from `src/lib/effect-test.ts`.',
    },
    schema: [],
  },
  create(context) {
    if (!TEST_FILE.test(context.filename)) return {}
    const owners = new Set(['Effect'])
    return {
      MemberExpression(node) {
        const name = staticName(node.property, node.computed) ?? ''
        const owner = context.sourceCode.getText(node.object)
        if (owners.has(owner) && name.startsWith('run'))
          report(context, node, `Effect.${name}`)
      },
      ImportDeclaration(node) {
        const source = node.source.value
        if (source === 'effect/ManagedRuntime')
          report(context, node, 'ManagedRuntime')
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportNamespaceSpecifier' &&
            source === 'effect/Effect'
          )
            owners.add(specifier.local.name)
          if (specifier.type !== 'ImportSpecifier') continue
          const name = staticName(specifier.imported, false) ?? ''
          if (source === 'effect' && name === 'Effect')
            owners.add(specifier.local.name)
          if (name === 'ManagedRuntime') report(context, specifier, name)
          if (source === 'effect/Effect' && name.startsWith('run'))
            report(context, specifier, `Effect.${name}`)
        }
      },
    }
  },
}
