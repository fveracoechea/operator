import type {Rule} from '@oxlint/plugins'

import {onImport} from './imports.ts'
import {
  contains,
  fileOf,
  layoutOf,
  resolveImport,
  stem,
  within,
} from './module-layout.ts'

const POINTER = 'See the `deep-modules` skill, topic `module-shape.md`.'

export const noRouteImportInModule: Rule = {
  meta: {
    type: 'problem',
    docs: {description: 'Keep a module from importing a route.'},
    messages: {
      route: `A module never imports a route, because routes are its callers: \`{{specifier}}\`. Move what both need into the module, and let the route import it. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const layout = layoutOf(context)
    const importer = fileOf(context)
    if (!within(layout.moduleRoots, importer)) return {}
    return onImport(context, (node, specifier) => {
      const target = resolveImport({layout, importer, specifier})
      if (target !== undefined && contains(layout.routesRoot, target))
        context.report({node, messageId: 'route', data: {specifier}})
    })
  },
}

export const noClientModuleEntry: Rule = {
  meta: {
    type: 'problem',
    docs: {description: 'Name a browser-facing module entry `main.ts`.'},
    messages: {
      client: `Name this entry \`main.ts\`. The router renders every component on the server as well, so a \`.client\` file on that path fails the SSR build. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    const file = fileOf(context)
    if (!within(layoutOf(context).moduleRoots, file)) return {}
    if (stem(file) !== 'main.client') return {}
    return {
      Program(node) {
        context.report({node, messageId: 'client'})
      },
    }
  },
}

export const noServerFunctionsInUi: Rule = {
  meta: {
    type: 'problem',
    docs: {description: "Keep a module's server functions out of UI files."},
    messages: {
      ui: `A component reads a server function's data through a query, never by importing \`{{specifier}}\`. Call the server function from the query options, and read those in the component. See the \`tanstack-tools\` skill, topic \`start-server-functions.md\`.`,
    },
    schema: [],
  },
  create(context) {
    if (!/\.[jt]sx$/u.test(context.filename)) return {}
    return onImport(context, (node, specifier, typeOnly) => {
      if (!typeOnly && stem(specifier) === '$functions')
        context.report({node, messageId: 'ui', data: {specifier}})
    })
  },
}
