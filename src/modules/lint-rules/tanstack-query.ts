import type {Rule} from '@oxlint/plugins'

import {calleeName, staticName} from './ast.ts'

const NON_SUSPENDING = new Set(['useQuery', 'useInfiniteQuery'])

/** Each deprecated `QueryClient` method, and the call that replaces it. */
const REPLACEMENT = new Map([
  ['ensureQueryData', "`queryClient.query({...options, staleTime: 'static'})`"],
  [
    'ensureInfiniteQueryData',
    "`queryClient.infiniteQuery({...options, staleTime: 'static'})`",
  ],
  ['prefetchQuery', '`queryClient.query(options)`'],
  ['prefetchInfiniteQuery', '`queryClient.infiniteQuery(options)`'],
])

export const namedSelect: Rule = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Give `select` a named selector.'},
    messages: {
      inline:
        'Give `select` a named, tested selector in place of an inline function. An inline `select` is a new function on each render, and a projection with no name is one nobody can reuse or test. See the `deep-modules` skill, topic `sub-modules.md`.',
    },
    schema: [],
  },
  create(context) {
    return {
      Property(node) {
        if (staticName(node.key, node.computed) !== 'select') return
        if (node.parent.type !== 'ObjectExpression') return
        const {value} = node
        if (
          value.type === 'ArrowFunctionExpression' ||
          value.type === 'FunctionExpression'
        )
          context.report({node: value, messageId: 'inline'})
      },
    }
  },
}

export const suspendingQuery: Rule = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Read query data with a suspending hook.'},
    messages: {
      nonSuspending:
        'Read with `useSuspenseQuery` or `useSuspenseInfiniteQuery`, so the surface loads behind its skeleton. A read that must not suspend keeps `{{hook}}` with an inline disable that gives its reason: `// oxlint-disable-next-line operator/suspending-query -- <reason>`. See the `react-best-practices` skill, topic `loading.md`.',
      grouped:
        'Read with `useSuspenseQueries` when the reads can share a Suspense boundary. If the UI needs independent loading, partial results, or local recovery, keep `useQueries` and give the reason at the call site: `// oxlint-disable-next-line operator/suspending-query -- <reason>`. See the `react-best-practices` skill, topic `loading.md`.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const hook = calleeName(node)
        if (hook === 'useQueries') context.report({node, messageId: 'grouped'})
        else if (hook !== undefined && NON_SUSPENDING.has(hook))
          context.report({node, messageId: 'nonSuspending', data: {hook}})
      },
    }
  },
}

export const queryClientMethods: Rule = {
  meta: {
    type: 'suggestion',
    docs: {description: 'Call the non-deprecated `QueryClient` methods.'},
    messages: {
      deprecated:
        'If the installed Query types support the replacement, call {{replacement}} instead of `{{method}}`. Preserve whether the caller waits, and handle rejection if the old method swallowed errors. Otherwise, turn off `operator/query-client-methods` until the project upgrades Query.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') return
        const method = calleeName(node)
        const replacement =
          method === undefined ? undefined : REPLACEMENT.get(method)
        if (method !== undefined && replacement !== undefined)
          context.report({
            node: node.callee.property,
            messageId: 'deprecated',
            data: {method, replacement},
          })
      },
    }
  },
}
