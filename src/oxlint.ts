import type {OxlintConfig} from 'oxlint'

/**
 * The operator rules a Consumer Project spreads into `defineConfig`, `rules`
 * included, with no built-in or Effect rule, because those are the project's
 * own choice.
 *
 * @see docs/adr/0010-operator-ships-a-shared-oxlint-config.md
 */
export const oxlintConfig = {
  jsPlugins: ['@fveracoechea/operator/oxlint-plugin'],
  rules: {
    'operator/form-options-owner': 'error',
    'operator/module-entry-imports': 'error',
    'operator/module-interface': 'error',
    'operator/lib-imports': 'error',
    'operator/public-collaborator-mocks': 'error',
    'operator/query-options-owner': 'error',
    'operator/synchronous-selectors': 'error',
    'operator/provide-at-entry': 'error',
    'operator/caller-imports': 'error',
    'operator/module-qualified-names': 'error',
    'operator/no-client-module-entry': 'error',
    'operator/no-inline-object-type': 'error',
    'operator/no-parameter-destructuring': 'error',
    'operator/no-route-import-in-module': 'error',
    'operator/no-server-functions-in-ui': 'error',
    'operator/no-service-make': 'error',
    'operator/disable-reason': 'error',
    'operator/env-through-schema': 'error',
    'operator/named-select': 'error',
    'operator/suspending-query': 'error',
    'operator/query-client-methods': 'error',
    'operator/no-numbered-palette': 'error',
    'operator/alpha-steps': 'error',
    'operator/badge-variant': 'error',
    'operator/no-dom-expect-in-wait-for': 'error',
    'operator/no-time-zone': 'error',
    'operator/jsdoc-only': 'error',
    'operator/one-sentence-jsdoc': 'error',
  },
} satisfies OxlintConfig
