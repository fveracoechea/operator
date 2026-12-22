import type {ESTree, Rule, SourceCode} from '@oxlint/plugins'

import {join} from 'node:path'

import {bindingOf, memberName, unwrapExpression} from './ast.ts'
import {fileOf, isTestFile, layoutOf, within} from './module-layout.ts'

type Node = ESTree.Node

const POINTER = 'See the `deep-modules` skill, topic `effect.md`.'

/** The one library file that may provide a captured context. */
const EFFECT_OPERATIONS = 'effect-operations.ts'

const PACKAGE = 'effect'

const LAYER_WIRING = ['provide', 'provideMerge']

/** The path below the `effect` package that an import binding names. */
function importedPath(node: Node): string[] | undefined {
  if (
    node.type !== 'ImportSpecifier' &&
    node.type !== 'ImportNamespaceSpecifier'
  )
    return undefined
  const declaration = node.parent
  if (
    declaration.type !== 'ImportDeclaration' ||
    declaration.importKind === 'type'
  )
    return undefined
  const from = declaration.source.value
  if (from !== PACKAGE && !from.startsWith(`${PACKAGE}/`)) return undefined
  const base = from === PACKAGE ? [] : [from.slice(PACKAGE.length + 1)]
  if (node.type === 'ImportNamespaceSpecifier') return base
  if (node.importKind === 'type') return undefined
  return [
    ...base,
    node.imported.type === 'Identifier'
      ? node.imported.name
      : node.imported.value,
  ]
}

/**
 * The path below a real `effect` import that an expression reaches through
 * members, such as `['Effect', 'provide']`, so a name alone never counts.
 */
function effectPath(source: SourceCode, input: Node): string[] | undefined {
  const node = unwrapExpression(input)
  if (node.type === 'MemberExpression') {
    const name = memberName(node)
    const base = effectPath(source, node.object)
    return name !== undefined && base !== undefined
      ? [...base, name]
      : undefined
  }
  for (const definition of bindingOf(source, node)?.defs ?? []) {
    const path = importedPath(definition.node)
    if (path !== undefined) return path
  }
  return undefined
}

function inClass(node: Node) {
  let current: Node | null = node.parent
  while (current !== null && current.type !== 'ClassBody')
    current = current.parent
  return current !== null
}

/** Where the linted file sits, which decides the calls it may make. */
interface FileScope {
  readonly inModule: boolean
  readonly operations: boolean
  readonly test: boolean
}

/** One use of a path below `effect`, at the node that names it. */
interface EffectUse {
  readonly scope: FileScope
  readonly node: Node
  readonly path: readonly string[] | undefined
}

function effectViolation(scope: FileScope, name: string) {
  if (name === 'provideContext')
    return scope.operations ? undefined : 'provideContext'
  if (!scope.inModule) return undefined
  if (name === 'provide') return 'provide'
  return name.startsWith('run') ? 'run' : undefined
}

/** The message for a use the file may not make, if it is one. */
function violation(use: EffectUse) {
  const {scope, node, path} = use
  if (path?.length !== 2) return undefined
  const [owner, name = ''] = path
  if (owner === 'Effect') return effectViolation(scope, name)
  if (!scope.inModule) return undefined
  if (owner === 'ManagedRuntime') return 'runtime'
  if (owner === 'Layer' && LAYER_WIRING.includes(name))
    return scope.test || inClass(node) ? undefined : 'layer'
  return undefined
}

export const provideAtEntry: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Provide Layers and run Effects only at an export target or a program entry.',
    },
    messages: {
      provide: `Only an export target or a program entry provides Layers, so wire a service's own dependencies with \`Layer.provide\` in its \`layer\` static, and pass a test's Layer to \`EffectTest.run\`. ${POINTER}`,
      run: `Only an export target or a program entry runs an Effect, so return the Effect to the caller instead of calling \`Effect.{{name}}\`. ${POINTER}`,
      layer: `A module wires dependencies with \`Layer.{{name}}\` only in a service class, such as its \`layer\` static, and an export target or a program entry merges those Layers. ${POINTER}`,
      runtime: `Only an export target or a program entry builds a \`ManagedRuntime\`, so return the Effect to the caller instead of running it here. ${POINTER}`,
      provideContext: `Only \`EffectOperations.provide\` in the library's \`effect-operations.ts\` provides a captured context. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    const file = fileOf(context)
    if (
      !within(layout.applicationRoots, file) ||
      within(layout.exclusions, file)
    )
      return {}
    const inModule = within(
      [...layout.moduleRoots, ...layout.workflowRoots],
      file
    )
    const operations = layout.libraryRoots.some(
      root => file === join(root, EFFECT_OPERATIONS)
    )
    const scope = {inModule, operations, test: isTestFile(file)}
    function check(node: Node, path: readonly string[] | undefined) {
      const messageId = violation({scope, node, path})
      if (messageId !== undefined)
        context.report({node, messageId, data: {name: path?.at(-1) ?? ''}})
    }
    return {
      MemberExpression(node) {
        check(node, effectPath(context.sourceCode, node))
      },
      ImportSpecifier(node) {
        check(node, importedPath(node))
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern' || node.init === null) return
        const base = effectPath(context.sourceCode, node.init)
        for (const property of node.id.properties) {
          const name =
            property.type === 'Property' ? memberName(property) : undefined
          if (base !== undefined && name !== undefined)
            check(property, [...base, name])
        }
      },
    }
  },
}
