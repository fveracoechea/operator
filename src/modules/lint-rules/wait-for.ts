import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {calleeName, initOf, staticName} from './ast.ts'

/** A Testing Library query or a DOM lookup, whose result is a node. */
const DOM_QUERY =
  /^(?:(?:get|query|find)(?:All)?By[A-Z]\w*|querySelector(?:All)?|closest|getElementById)$/u

/** The jest-dom matchers, which take a node as the received value. */
const DOM_MATCHERS = new Set([
  'toBeChecked',
  'toBeDisabled',
  'toBeEmptyDOMElement',
  'toBeEnabled',
  'toBeInTheDocument',
  'toBeInvalid',
  'toBePartiallyChecked',
  'toBeRequired',
  'toBeValid',
  'toBeVisible',
  'toContainElement',
  'toContainHTML',
  'toHaveAccessibleDescription',
  'toHaveAccessibleName',
  'toHaveAttribute',
  'toHaveClass',
  'toHaveDisplayValue',
  'toHaveErrorMessage',
  'toHaveFocus',
  'toHaveFormValues',
  'toHaveRole',
  'toHaveStyle',
  'toHaveTextContent',
  'toHaveValue',
])

const MODIFIERS = new Set(['not', 'resolves', 'rejects'])

/** Whether a node sits in the callback that a `waitFor` call polls. */
function insideWaitFor(node: ESTree.Node) {
  let current: ESTree.Node | null = node.parent
  while (current !== null) {
    const {parent} = current
    if (
      (current.type === 'ArrowFunctionExpression' ||
        current.type === 'FunctionExpression') &&
      parent?.type === 'CallExpression' &&
      parent.arguments[0] === current &&
      calleeName(parent) === 'waitFor'
    )
      return true
    current = parent
  }
  return false
}

/** The matcher an `expect(...)` call ends in, past `.not` and `.resolves`. */
function matcherOf(expectCall: ESTree.CallExpression) {
  let current: ESTree.Node = expectCall
  while (
    current.parent?.type === 'MemberExpression' &&
    current.parent.object === current
  ) {
    const name = staticName(current.parent.property, current.parent.computed)
    if (name === undefined || !MODIFIERS.has(name)) return name
    current = current.parent
  }
  return undefined
}

function isDomQuery(node: ESTree.Node | undefined): boolean {
  if (node?.type === 'AwaitExpression') return isDomQuery(node.argument)
  if (node?.type !== 'CallExpression') return false
  const name = calleeName(node)
  return name !== undefined && DOM_QUERY.test(name)
}

function isDomNode(context: Context, received: ESTree.Node) {
  if (isDomQuery(received)) return true
  return received.type === 'Identifier' && isDomQuery(initOf(context, received))
}

export const noDomExpectInWaitFor: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Keep a DOM node out of an `expect` inside `waitFor`.',
    },
    messages: {
      node: "Give `expect` a value that is not a DOM node inside `waitFor`. A failed check makes Bun describe the node and the whole document behind it, which has cost 4 s and 5.5 GB. Wait for a removal with `waitForElementToBeRemoved` or a removal helper, or assert on a boolean such as `screen.queryByText('Saving') === null`. See the `bun` skill, section `Test with bun test`.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'expect')
          return
        const received = node.arguments.at(0)
        if (received === undefined || received.type === 'SpreadElement') return
        if (!insideWaitFor(node)) return
        const matcher = matcherOf(node)
        const domMatcher = matcher !== undefined && DOM_MATCHERS.has(matcher)
        if (domMatcher || isDomNode(context, received))
          context.report({node, messageId: 'node'})
      },
    }
  },
}
