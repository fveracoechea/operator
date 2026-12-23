import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {Effect, Schema} from 'effect'

import {calleeName, initOf, staticName} from './ast.ts'
import {isListed, optionsOf} from './rule-context.ts'

const LOCALE_METHODS = new Set([
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
])

const Options = Schema.Struct({
  allowFiles: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
})

/** The options argument of a date formatter call, or undefined. */
function formatterOptions(call: ESTree.CallExpression | ESTree.NewExpression) {
  const name = calleeName(call)
  const isFormatter =
    name === 'DateTimeFormat' ||
    (call.callee.type === 'MemberExpression' &&
      name !== undefined &&
      LOCALE_METHODS.has(name))
  return isFormatter ? call.arguments[1] : undefined
}

/** The object literal the options are, directly or through a `const`. */
function objectOf(
  context: Context,
  node: ESTree.Node | undefined
): ESTree.ObjectExpression | undefined {
  if (node?.type === 'Identifier')
    return objectOf(context, initOf(context, node))
  if (node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression')
    return objectOf(context, node.expression)
  return node?.type === 'ObjectExpression' ? node : undefined
}

export const noTimeZone: Rule = {
  meta: {
    type: 'problem',
    docs: {description: "Render a date on the viewer's zone."},
    messages: {
      zone: "Drop `timeZone` from this formatter, so the date renders on the viewer's zone. A formatter that must pin one, such as a calendar date the server wrote down, lives in a file this rule's `allowFiles` lists, with its reason beside it. See the `tanstack-tools` skill, topic `start-routes-and-ssr.md`.",
    },
    schema: [
      {
        type: 'object',
        properties: {allowFiles: {type: 'array', items: {type: 'string'}}},
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const {allowFiles} = optionsOf(context, Options)
    if (isListed(context, allowFiles)) return {}
    function check(call: ESTree.CallExpression | ESTree.NewExpression) {
      const options = objectOf(context, formatterOptions(call))
      for (const property of options?.properties ?? []) {
        if (property.type !== 'Property') continue
        if (staticName(property.key, property.computed) === 'timeZone')
          context.report({node: property, messageId: 'zone'})
      }
    }
    return {CallExpression: check, NewExpression: check}
  },
}
