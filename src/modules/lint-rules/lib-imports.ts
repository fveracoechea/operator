import type {Rule} from '@oxlint/plugins'

import {onImport} from './imports.ts'
import {
  fileOf,
  isTestFile,
  layoutOf,
  resolveImport,
  within,
} from './module-layout.ts'

const CODE_FILE = /\.[cm]?[jt]sx?$/u

export const libImports: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Keep library code from importing the project's modules, callers and tooling.",
    },
    messages: {
      dependency:
        'A library file imports only the library and packages, types included, never `{{specifier}}`. Move the code that needs it into a module, or pass the value in. See the `deep-modules` skill, topic `module-shape.md`.',
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    const importer = fileOf(context)
    if (
      !within(layout.libraryRoots, importer) ||
      within(layout.exclusions, importer) ||
      isTestFile(importer)
    )
      return {}
    return onImport(context, (node, specifier) => {
      const target = resolveImport({layout, importer, specifier})
      if (
        target !== undefined &&
        CODE_FILE.test(target) &&
        !within(layout.libraryRoots, target)
      )
        context.report({node, messageId: 'dependency', data: {specifier}})
    })
  },
}
