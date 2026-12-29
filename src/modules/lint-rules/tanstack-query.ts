import type {ESTree, Rule, SourceCode, Variable} from '@oxlint/plugins'

import {
  bindingForReference,
  calleeName,
  isUnshadowedIdentifier,
  staticName,
  unwrapExpression,
} from './ast.ts'

const NON_SUSPENDING = new Set(['useQuery', 'useInfiniteQuery'])
const REACT_QUERY = '@tanstack/react-query'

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

type GroupedSource = 'namespace' | 'useQueries'

function importedGroupedSource(
  specifier: ESTree.Node
): GroupedSource | undefined {
  const declaration = specifier.parent
  if (
    declaration?.type !== 'ImportDeclaration' ||
    declaration.source.value !== REACT_QUERY ||
    declaration.importKind === 'type'
  )
    return undefined
  if (specifier.type === 'ImportNamespaceSpecifier') return 'namespace'
  if (
    specifier.type === 'ImportSpecifier' &&
    specifier.importKind !== 'type' &&
    staticName(specifier.imported, false) === 'useQueries'
  )
    return 'useQueries'
  return undefined
}

function isReactQueryRequireCall(call: ESTree.CallExpression) {
  const [specifier] = call.arguments
  if (
    specifier?.type !== 'Literal' ||
    specifier.value !== REACT_QUERY ||
    call.arguments.length !== 1
  )
    return false
  const callee = unwrapExpression(call.callee)
  return callee.type === 'Identifier' && callee.name === 'require'
}

function constInitializer(declaration: ESTree.Node) {
  return declaration.type === 'VariableDeclarator' &&
    declaration.parent.type === 'VariableDeclaration' &&
    declaration.parent.kind === 'const'
    ? (declaration.init ?? undefined)
    : undefined
}

function groupedReadResolver(source: SourceCode) {
  function isGroupedKey(key: ESTree.Node, computed: boolean): boolean {
    if (!computed) return staticName(key, false) === 'useQueries'
    const value = unwrapExpression(key)
    if (value.type === 'TemplateLiteral')
      return (
        value.expressions.length === 0 &&
        value.quasis[0]?.value.cooked === 'useQueries'
      )
    if (value.type !== 'Identifier')
      return staticName(value, true) === 'useQueries'

    const declaration = bindingForReference(source, value)?.defs[0]?.node
    if (
      declaration?.type !== 'VariableDeclarator' ||
      declaration.id.type !== 'Identifier'
    )
      return false
    const initializer = constInitializer(declaration)
    return (
      initializer !== undefined &&
      staticName(unwrapExpression(initializer), true) === 'useQueries'
    )
  }

  function bindingSource(
    binding: Variable,
    seen: Set<Variable>
  ): GroupedSource | undefined {
    if (seen.has(binding)) return undefined
    const [definition] = binding.defs
    if (definition === undefined) return undefined
    const declaration = definition.node
    if (declaration.type !== 'VariableDeclarator')
      return importedGroupedSource(declaration)
    const initializer = constInitializer(declaration)
    if (initializer === undefined) return undefined
    seen.add(binding)
    const {id} = declaration
    if (id.type === 'Identifier') return groupedSource(initializer, seen)
    if (
      id.type === 'ObjectPattern' &&
      id.properties.some(
        property =>
          property.type === 'Property' &&
          property.value === definition.name &&
          isGroupedKey(property.key, property.computed)
      ) &&
      groupedSource(initializer, seen) === 'namespace'
    )
      return 'useQueries'
    return undefined
  }

  function groupedSource(
    input: ESTree.Node,
    seen: Set<Variable>
  ): GroupedSource | undefined {
    const node = unwrapExpression(input)
    if (node.type === 'CallExpression')
      return isReactQueryRequireCall(node) &&
        isUnshadowedIdentifier(source, unwrapExpression(node.callee), 'require')
        ? 'namespace'
        : undefined
    if (node.type === 'MemberExpression')
      return isGroupedKey(node.property, node.computed) &&
        groupedSource(node.object, seen) === 'namespace'
        ? 'useQueries'
        : undefined
    const binding = bindingForReference(source, node)
    return binding === undefined ? undefined : bindingSource(binding, seen)
  }

  return (callee: ESTree.Node) =>
    groupedSource(callee, new Set()) === 'useQueries'
}

export const suspendingQuery: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Read query data with a suspending hook. Grouped reads are resolved within the file.',
    },
    messages: {
      nonSuspending:
        'Read with `useSuspenseQuery` or `useSuspenseInfiniteQuery`, so the surface loads behind its skeleton. A read that must not suspend keeps `{{hook}}` with an inline disable that gives its reason: `// oxlint-disable-next-line operator/suspending-query -- <reason>`. See the `react-best-practices` skill, topic `loading.md`.',
      grouped:
        'Read with `useSuspenseQueries` when the reads can share a Suspense boundary. If the UI needs independent loading, partial results, or local recovery, keep `useQueries` and give the reason at the call site: `// oxlint-disable-next-line operator/suspending-query -- <reason>`. See the `react-best-practices` skill, topic `loading.md`.',
    },
    schema: [],
  },
  create(context) {
    let hasQueryOrigin = false
    const calls: ESTree.CallExpression[] = []
    return {
      ImportDeclaration(node) {
        if (node.source.value === REACT_QUERY && node.importKind !== 'type')
          hasQueryOrigin = true
      },
      CallExpression(node) {
        if (!hasQueryOrigin && isReactQueryRequireCall(node))
          hasQueryOrigin = true
        calls.push(node)
      },
      'Program:exit'() {
        const isGroupedRead = hasQueryOrigin
          ? groupedReadResolver(context.sourceCode)
          : undefined
        for (const node of calls) {
          if (isGroupedRead?.(node.callee) === true) {
            context.report({node, messageId: 'grouped'})
            continue
          }
          const hook = calleeName(node)
          if (hook !== undefined && NON_SUSPENDING.has(hook))
            context.report({node, messageId: 'nonSuspending', data: {hook}})
        }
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
