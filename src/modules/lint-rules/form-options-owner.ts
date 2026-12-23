import type {Context, ESTree, Rule} from '@oxlint/plugins'

import {calleeName, staticName} from './ast.ts'
import {
  fileOf,
  isTestFile,
  layoutOf,
  modulePathOf,
  resolveImport,
  stem,
} from './module-layout.ts'

const TANSTACK_FORM = /^@tanstack\/(?:[a-z]+-)?form(?:-core)?$/u

const FORM_HOOKS = new Set(['useForm', 'useAppForm'])

const POINTER = 'See the `deep-modules` skill, topic `sub-modules.md`.'

/**
 * Whether the linted file is a feature's `form-options.ts`, or the
 * `form-options/main.ts` the group becomes on its second file.
 */
function isGroupEntry(context: Context) {
  const place = modulePathOf(layoutOf(context), fileOf(context))
  if (place === undefined) return false
  const {segments} = place
  const file = stem(segments.at(-1) ?? '')
  if (file === 'form-options') return segments.length >= 2
  return (
    file === 'main' &&
    segments.at(-2) === 'form-options' &&
    segments.length >= 3
  )
}

/** The name an import specifier takes from its module. */
function importedName(specifier: ESTree.ImportSpecifier) {
  const {imported} = specifier
  return imported.type === 'Identifier' ? imported.name : imported.value
}

export const formOptionsOwner: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Keep a form's options in its feature's `formOptions` group.",
    },
    messages: {
      call: `Call TanStack Form's \`formOptions()\` only in the feature's \`form-options.ts\`, or in \`form-options/main.ts\` once the group has a second file, and spread an entry such as \`Contact.formOptions.create()\` into the form. ${POINTER}`,
      defaults: `Move these \`defaultValues\` into an entry of the feature's \`formOptions\` group, and spread that entry into \`{{hook}}\` beside \`onSubmit\`. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const importer = fileOf(context)
    if (isGroupEntry(context) || isTestFile(importer)) return {}
    const layout = layoutOf(context)
    const locals = new Set<string>()
    const namespaces = new Set<string>()
    const foreign = new Set<string>()

    function isForeign(callee: ESTree.Node) {
      const owner = callee.type === 'MemberExpression' ? callee.object : callee
      return owner.type === 'Identifier' && foreign.has(owner.name)
    }

    function isFormOptions(callee: ESTree.Node) {
      if (callee.type === 'Identifier') return locals.has(callee.name)
      return (
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        namespaces.has(callee.object.name) &&
        staticName(callee.property, callee.computed) === 'formOptions'
      )
    }

    return {
      ImportDeclaration(node) {
        const source = node.source.value
        if (
          !TANSTACK_FORM.test(source) &&
          resolveImport({layout, importer, specifier: source}) === undefined
        )
          for (const item of node.specifiers) foreign.add(item.local.name)
        if (!TANSTACK_FORM.test(source)) return
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportNamespaceSpecifier')
            namespaces.add(specifier.local.name)
          if (
            specifier.type === 'ImportSpecifier' &&
            importedName(specifier) === 'formOptions'
          )
            locals.add(specifier.local.name)
        }
      },
      CallExpression(node) {
        if (isFormOptions(node.callee)) {
          context.report({node, messageId: 'call'})
          return
        }
        const hook = calleeName(node)
        const [options] = node.arguments
        if (
          hook === undefined ||
          !FORM_HOOKS.has(hook) ||
          isForeign(node.callee) ||
          options?.type !== 'ObjectExpression'
        )
          return
        for (const property of options.properties)
          if (
            property.type === 'Property' &&
            staticName(property.key, property.computed) === 'defaultValues'
          )
            context.report({
              node: property,
              messageId: 'defaults',
              data: {hook},
            })
      },
    }
  },
}
