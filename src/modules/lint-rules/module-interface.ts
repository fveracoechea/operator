import type {ProjectLayout} from './module-layout.ts'
import type {Context, ESTree, Rule, SourceCode, Variable} from '@oxlint/plugins'

import {dirname} from 'node:path'

import {bindingOf, memberName, unwrapExpression} from './ast.ts'
import {
  fileOf,
  isModuleEntry,
  layoutOf,
  resolveImport,
  stem,
} from './module-layout.ts'

type Node = ESTree.Node

const POINTER = 'See the `deep-modules` skill, topic `module-shape.md`.'

const PASCAL_CASE = /^[A-Z][A-Za-z\d]*$/u

/** One step of {@link resolved}, with the bindings already followed. */
interface Resolving {
  readonly source: SourceCode
  readonly seen: Set<Variable>
}

function localMember(state: Resolving, node: ESTree.MemberExpression): Node {
  const name = memberName(node)
  if (name === undefined) return node
  const object = resolved(state, node.object)
  if (object.type !== 'ObjectExpression') return node
  for (const property of object.properties.toReversed()) {
    if (property.type !== 'Property') return node
    const candidate = memberName(property)
    if (candidate === undefined) return node
    if (candidate === name)
      return property.kind === 'init' ? resolved(state, property.value) : node
  }
  return node
}

/** The object literal or name that `Object.freeze(...)` wraps. */
function frozen(node: Node) {
  if (node.type !== 'CallExpression') return undefined
  const {callee} = node
  const [argument] = node.arguments
  if (
    callee.type !== 'MemberExpression' ||
    callee.object.type !== 'Identifier' ||
    callee.object.name !== 'Object' ||
    memberName(callee) !== 'freeze' ||
    argument === undefined ||
    argument.type === 'SpreadElement'
  )
    return undefined
  return argument
}

/**
 * The value an export reaches through local bindings, object members and
 * `Object.freeze`, where a spread, a computed key or a getter keeps it opaque.
 */
function resolved(state: Resolving, input: Node): Node {
  const node = unwrapExpression(input)
  if (node.type === 'MemberExpression') return localMember(state, node)
  const argument = frozen(node)
  if (argument !== undefined) return resolved(state, argument)
  const binding = bindingOf(state.source, node)
  if (binding === undefined || state.seen.has(binding)) return node
  state.seen.add(binding)
  for (const definition of binding.defs) {
    if (definition.type === 'FunctionName') return definition.node
    if (definition.type === 'ClassName') return definition.node
    if (
      definition.node.type === 'VariableDeclarator' &&
      definition.node.init !== null
    )
      return resolved(state, definition.node.init)
  }
  return node
}

function resolve(source: SourceCode, input: Node) {
  return resolved({source, seen: new Set()}, input)
}

function isCallable(node: Node) {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'TSDeclareFunction' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression'
  )
}

function isSignedNumber(source: SourceCode, node: Node) {
  if (node.type !== 'UnaryExpression') return false
  if (node.operator !== '-' && node.operator !== '+') return false
  const argument = resolve(source, node.argument)
  return (
    argument.type === 'Literal' &&
    (typeof argument.value === 'number' || typeof argument.value === 'bigint')
  )
}

/**
 * Whether a value is plain data: literals, what an operator or a template
 * computes, and arrays and objects of them.
 */
function isData(source: SourceCode, input: Node, seen: Set<Node>): boolean {
  const node = resolve(source, input)
  if (seen.has(node)) return false
  const next = new Set([...seen, node])
  if (node.type === 'Literal') return true
  if (node.type === 'ArrayExpression')
    return node.elements.every(
      item => item === null || isData(source, item, next)
    )
  if (node.type === 'ObjectExpression')
    return node.properties.every(
      item =>
        item.type === 'Property' &&
        item.kind === 'init' &&
        !item.method &&
        isData(source, item.value, next)
    )
  if (node.type === 'BinaryExpression' || node.type === 'TemplateLiteral')
    return true
  return isSignedNumber(source, node)
}

/** Whether a class is `class X extends Context.Service<X, Shape>()(key)`. */
function isService(node: ESTree.Class) {
  const {superClass} = node
  if (superClass?.type !== 'CallExpression') return false
  const factory = superClass.callee
  return (
    factory.type === 'CallExpression' &&
    factory.callee.type === 'MemberExpression' &&
    memberName(factory.callee) === 'Service'
  )
}

function exportName(node: ESTree.ModuleExportName) {
  return node.type === 'Identifier' ? node.name : node.value
}

/** The values a local export statement publishes, by name. */
function exportedValues(node: ESTree.ExportNamedDeclaration) {
  const {declaration} = node
  if (declaration?.type === 'VariableDeclaration')
    return declaration.declarations.flatMap(item =>
      item.id.type === 'Identifier' && item.init !== null
        ? [{name: item.id.name, value: item.init}]
        : []
    )
  if (
    declaration?.type === 'FunctionDeclaration' ||
    declaration?.type === 'TSDeclareFunction'
  )
    return [{name: declaration.id?.name ?? '', value: declaration}]
  if (node.exportKind === 'type' || node.source !== null) return []
  return node.specifiers
    .filter(item => item.exportKind !== 'type')
    .map(item => ({name: exportName(item.exported), value: item.local}))
}

/** Counts what one entry exports, as it reports each export on the way. */
interface EntryScan {
  readonly context: Context
  readonly layout: ProjectLayout
  objects: number
  services: number
  data: number
}

function scanValue(scan: EntryScan, name: string, input: Node) {
  const {context} = scan
  if (name === 'default') context.report({node: input, messageId: 'interface'})
  const value = resolve(context.sourceCode, input)
  if (isCallable(value))
    context.report({node: input, messageId: 'operation', data: {name}})
  if (value.type === 'ClassDeclaration' && isService(value)) scan.services++
  if (value.type !== 'ObjectExpression') return
  const named = PASCAL_CASE.test(name)
  if (!isData(context.sourceCode, value, new Set())) {
    scan.objects++
    if (!named) context.report({node: input, messageId: 'interface'})
  } else if (named && value.properties.length > 0) scan.data++
}

function scanReExport(scan: EntryScan, node: ESTree.ExportNamedDeclaration) {
  if (node.source === null || node.exportKind === 'type') return
  const shared = [...scan.layout.schemaEntries, 'errors.ts'].map(name =>
    stem(name)
  )
  const importer = fileOf(scan.context)
  const target = resolveImport({
    layout: scan.layout,
    importer,
    specifier: node.source.value,
  })
  const beside = target === undefined || dirname(target) === dirname(importer)
  if (beside && shared.includes(stem(node.source.value))) return
  for (const item of node.specifiers)
    if (item.exportKind !== 'type')
      scan.context.report({
        node: item,
        messageId: 'reexport',
        data: {name: exportName(item.exported)},
      })
}

function scanStatement(scan: EntryScan, statement: ESTree.Statement) {
  if (
    statement.type === 'ExportDefaultDeclaration' ||
    (statement.type === 'ExportAllDeclaration' &&
      statement.exportKind !== 'type')
  )
    scan.context.report({node: statement, messageId: 'interface'})
  if (statement.type !== 'ExportNamedDeclaration') return
  const {declaration} = statement
  if (declaration?.type === 'ClassDeclaration' && isService(declaration)) {
    scan.services++
    if (!PASCAL_CASE.test(declaration.id?.name ?? ''))
      scan.context.report({node: declaration, messageId: 'interface'})
  }
  scanReExport(scan, statement)
  for (const item of exportedValues(statement))
    scanValue(scan, item.name, item.value)
}

export const moduleInterface: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Export one named interface from a module's entry: a plain object or a service class.",
    },
    messages: {
      operation: `Put \`{{name}}\` on the module's interface object instead of exporting it alone, since callers reach every operation through that one object. ${POINTER}`,
      interface: `Export one named PascalCase interface from a module's entry, a plain object or a \`Context.Service\` class, with only constants and types beside it. ${POINTER}`,
      reexport: `Re-export only Schemas from \`schemas.ts\`, errors from \`errors.ts\` and types from any file here, and reach \`{{name}}\` through the interface object. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    if (!isModuleEntry(layout, fileOf(context))) return {}
    return {
      Program(node) {
        const scan: EntryScan = {
          context,
          layout,
          objects: 0,
          services: 0,
          data: 0,
        }
        for (const statement of node.body) scanStatement(scan, statement)
        const {objects, services, data} = scan
        if (
          objects > 1 ||
          services > 1 ||
          (objects === 0 && services === 0 && data === 0)
        )
          context.report({node, messageId: 'interface'})
      },
    }
  },
}
