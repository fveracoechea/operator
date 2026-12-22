import type {Rule} from '@oxlint/plugins'

import {onImport} from './imports.ts'
import {
  fileOf,
  layoutOf,
  outsideModules,
  resolveImport,
} from './module-layout.ts'
import {isPrivateImport, ownersCache} from './ownership.ts'

export const moduleEntryImports: Rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Reach a module or a sub-module only through its entry files.',
    },
    messages: {
      private:
        "Import `{{specifier}}` through its owner's entry file. Every other file of a module or a sub-module is private, a child's entry belongs to its parent, and a sub-module reads only its ancestors' `schemas.ts` and `errors.ts`. See the `deep-modules` skill, topic `sub-modules.md`.",
    },
    schema: [],
  },
  createOnce(context) {
    const ownersOf = ownersCache()
    let check: ((specifier: string) => boolean) | undefined
    return {
      before() {
        const layout = layoutOf(context)
        const importer = fileOf(context)
        if (outsideModules(layout, importer)) return false
        const owners = ownersOf(layout)
        check = specifier => {
          const target = resolveImport({layout, importer, specifier})
          return (
            target !== undefined &&
            isPrivateImport({layout, owners, importer, target})
          )
        }
        return undefined
      },
      ...onImport(context, (node, specifier) => {
        if (check?.(specifier) === true)
          context.report({node, messageId: 'private', data: {specifier}})
      }),
    }
  },
}
