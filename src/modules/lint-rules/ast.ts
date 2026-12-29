import type {
  Context,
  ESTree,
  Scope,
  SourceCode,
  Variable,
} from '@oxlint/plugins'

type Node = ESTree.Node

const referenceBindings = new WeakMap<
  Scope,
  ReadonlyMap<Node, Variable | null>
>()

/** The variable an identifier reads, from the nearest scope that declares it. */
export function bindingOf(
  source: SourceCode,
  node: Node
): Variable | undefined {
  if (node.type !== 'Identifier') return undefined
  let scope: ReturnType<SourceCode['getScope']> | null = source.getScope(node)
  while (scope !== null) {
    const binding = scope.set.get(node.name)
    if (binding !== undefined) return binding
    scope = scope.upper
  }
  return undefined
}

export function bindingForReference(
  source: SourceCode,
  node: Node
): Variable | undefined {
  if (node.type !== 'Identifier') return undefined
  let scope: ReturnType<SourceCode['getScope']> | null = source.getScope(node)
  while (scope !== null) {
    let bindings = referenceBindings.get(scope)
    if (bindings === undefined) {
      bindings = new Map(
        scope.references.map(reference => [
          reference.identifier,
          reference.resolved,
        ])
      )
      referenceBindings.set(scope, bindings)
    }
    const binding = bindings.get(node)
    if (binding !== undefined) return binding ?? undefined
    scope = scope.upper
  }
  return undefined
}

export function isUnshadowedIdentifier(
  source: SourceCode,
  node: Node,
  name: string
) {
  return (
    node.type === 'Identifier' &&
    node.name === name &&
    (bindingForReference(source, node)?.defs.length ?? 0) === 0
  )
}

/** The expression that parentheses, type assertions and optional chains wrap. */
export function unwrapExpression(input: Node): Node {
  let node = input
  while (
    node.type === 'ParenthesizedExpression' ||
    node.type === 'TSAsExpression' ||
    node.type === 'TSTypeAssertion' ||
    node.type === 'TSNonNullExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'ChainExpression'
  )
    node = node.expression
  return node
}

/**
 * The value a name holds through `const` aliases, which stops at the last
 * known node on a cycle or on a binding it cannot follow.
 */
export function resolveLocalValue(
  source: SourceCode,
  input: Node,
  seen = new Set<Variable>()
): Node {
  const node = unwrapExpression(input)
  const binding = bindingOf(source, node)
  if (binding === undefined || seen.has(binding)) return node
  seen.add(binding)
  for (const definition of binding.defs) {
    const declaration = definition.node
    if (
      declaration.type === 'VariableDeclarator' &&
      declaration.parent.type === 'VariableDeclaration' &&
      declaration.parent.kind === 'const' &&
      declaration.init !== null
    )
      return resolveLocalValue(source, declaration.init, seen)
  }
  return node
}

/** An object literal's property, `b: 1` in `{b: 1}`. */
type PropertyNode = Extract<Node, {type: 'Property'}>

/** The name a member access or an object property spells, when static. */
export function memberName(
  node: ESTree.MemberExpression | PropertyNode
): string | undefined {
  const key = node.type === 'Property' ? node.key : node.property
  if (!node.computed && key.type === 'Identifier') return key.name
  return key.type === 'Literal' ? String(key.value) : undefined
}

/** The name a key or a member property spells: `a.b`, `a['b']`, `{b: 1}`. */
export function staticName(key: Node, computed: boolean): string | undefined {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return undefined
}

/** The name a call reaches, such as `useQuery` in `client.useQuery()`. */
export function calleeName(call: ESTree.CallExpression | ESTree.NewExpression) {
  const {callee} = call
  if (callee.type === 'Identifier') return callee.name
  if (callee.type === 'MemberExpression')
    return staticName(callee.property, callee.computed)
  return undefined
}

/** A node that names a binding, such as an identifier read in an argument. */
interface NamedNode {
  readonly type: 'Identifier'
  readonly name: string
}

/**
 * The value a `const` or `let` binding starts with, for a rule that must see
 * through `const options = {...}` to the object.
 */
export function initOf(context: Context, identifier: ESTree.Node & NamedNode) {
  let scope: ReturnType<typeof context.sourceCode.getScope> | null =
    context.sourceCode.getScope(identifier)
  while (scope !== null) {
    const variable = scope.set.get(identifier.name)
    if (variable !== undefined) {
      const definition = variable.defs[0]?.node
      return definition?.type === 'VariableDeclarator'
        ? (definition.init ?? undefined)
        : undefined
    }
    scope = scope.upper
  }
  return undefined
}

/**
 * Every string a class list can be built from: literals, template text, and
 * what `cn(...)`, a ternary, a `&&` or an object of conditional classes holds.
 */
export function stringsIn(node: Node | null | undefined): string[] {
  if (node === null || node === undefined) return []
  if (node.type === 'Literal')
    return typeof node.value === 'string' ? [node.value] : []
  if (node.type === 'TemplateLiteral')
    return [
      ...node.quasis.map(quasi => quasi.value.cooked ?? quasi.value.raw),
      ...node.expressions.flatMap(stringsIn),
    ]
  if (node.type === 'JSXExpressionContainer')
    return node.expression.type === 'JSXEmptyExpression'
      ? []
      : stringsIn(node.expression)
  if (node.type === 'CallExpression') return node.arguments.flatMap(stringsIn)
  if (node.type === 'ConditionalExpression')
    return [...stringsIn(node.consequent), ...stringsIn(node.alternate)]
  if (node.type === 'LogicalExpression')
    return [...stringsIn(node.left), ...stringsIn(node.right)]
  if (node.type === 'ArrayExpression') return node.elements.flatMap(stringsIn)
  if (node.type === 'ObjectExpression')
    return node.properties.flatMap(property =>
      property.type === 'Property' ? stringsIn(property.key) : []
    )
  return []
}
