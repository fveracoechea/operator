import type {Rule} from '@oxlint/plugins'

import {callerImports} from './caller-imports.ts'
import {jsdocOnly, oneSentenceJsdoc} from './comments.ts'
import {noTimeZone} from './dates.ts'
import {disableReason} from './disable-reason.ts'
import {effectTestRunner} from './effect-test-runner.ts'
import {envThroughSchema, noCiEnv} from './env.ts'
import {formOptionsOwner} from './form-options-owner.ts'
import {libImports} from './lib-imports.ts'
import {
  noClientModuleEntry,
  noRouteImportInModule,
  noServerFunctionsInUi,
} from './module-boundaries.ts'
import {moduleEntryImports} from './module-entry-imports.ts'
import {moduleInterface} from './module-interface.ts'
import {projectLayout, resolveImport} from './module-layout.ts'
import {moduleQualifiedNames} from './module-qualified-names.ts'
import {namedEffect} from './named-effect.ts'
import {noInlineObjectType} from './no-inline-object-type.ts'
import {noParameterDestructuring} from './no-parameter-destructuring.ts'
import {noProductionLayerMock} from './no-production-layer-mock.ts'
import {noServiceMake} from './no-service-make.ts'
import {isProductionFile, ownerOf, ownersIn} from './ownership.ts'
import {provideAtEntry} from './provide-at-entry.ts'
import {publicCollaboratorMocks} from './public-collaborator-mocks.ts'
import {queryOptionsOwner} from './query-options-owner.ts'
import {synchronousSelectors} from './synchronous-selectors.ts'
import {
  namedSelect,
  queryClientMethods,
  suspendingQuery,
} from './tanstack-query.ts'
import {noDomExpectInWaitFor} from './wait-for.ts'

/** Each `operator/` rule by its id, with the deep-module rules first. */
const rules = {
  'form-options-owner': formOptionsOwner,
  'module-entry-imports': moduleEntryImports,
  'module-interface': moduleInterface,
  'lib-imports': libImports,
  'public-collaborator-mocks': publicCollaboratorMocks,
  'query-options-owner': queryOptionsOwner,
  'synchronous-selectors': synchronousSelectors,
  'provide-at-entry': provideAtEntry,
  'caller-imports': callerImports,
  'module-qualified-names': moduleQualifiedNames,
  'no-client-module-entry': noClientModuleEntry,
  'no-inline-object-type': noInlineObjectType,
  'no-parameter-destructuring': noParameterDestructuring,
  'no-route-import-in-module': noRouteImportInModule,
  'no-server-functions-in-ui': noServerFunctionsInUi,
  'no-service-make': noServiceMake,
  'disable-reason': disableReason,
  'env-through-schema': envThroughSchema,
  'named-effect': namedEffect,
  'named-select': namedSelect,
  'suspending-query': suspendingQuery,
  'query-client-methods': queryClientMethods,
  'no-dom-expect-in-wait-for': noDomExpectInWaitFor,
  'no-time-zone': noTimeZone,
  'jsdoc-only': jsdocOnly,
  'one-sentence-jsdoc': oneSentenceJsdoc,
  'effect-test-runner': effectTestRunner,
  'no-production-layer-mock': noProductionLayerMock,
  'no-ci-env': noCiEnv,
} satisfies Record<string, Rule>

/**
 * How the rules read a project's Layout, which `operator structure` reads the
 * same way: absolute paths, the folders that own code, and where an import
 * lands.
 */
const layout = {
  of: projectLayout,
  owners: ownersIn,
  ownerOf,
  isProductionFile,
  resolveImport,
}

/**
 * Operator's oxlint rules as plain visitors, which the plugin publishes, and
 * the Layout helpers they share with `operator structure`.
 */
export const LintRules = {rules, layout}

export type {ImportInput, LayoutInput, ProjectLayout} from './module-layout.ts'
export type {Owners, OwnersInput} from './ownership.ts'
export {Layout} from './schemas.ts'
