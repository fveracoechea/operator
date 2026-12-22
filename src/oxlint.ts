import type {OxlintConfig} from 'oxlint'

/**
 * The jarvis rules a Consumer Project spreads into `defineConfig`, `rules`
 * included, with no built-in or Effect rule, because those are the project's
 * own choice.
 *
 * @see docs/adr/0015-jarvis-ships-a-shared-oxlint-config.md
 */
export const oxlintConfig = {
  jsPlugins: ['@terzo-ai/jarvis/oxlint-plugin'],
  rules: {
    'jarvis/form-options-owner': 'error',
    'jarvis/module-entry-imports': 'error',
    'jarvis/module-interface': 'error',
    'jarvis/lib-imports': 'error',
    'jarvis/public-collaborator-mocks': 'error',
    'jarvis/query-options-owner': 'error',
    'jarvis/synchronous-selectors': 'error',
    'jarvis/provide-at-entry': 'error',
    'jarvis/caller-imports': 'error',
    'jarvis/module-qualified-names': 'error',
    'jarvis/no-client-module-entry': 'error',
    'jarvis/no-inline-object-type': 'error',
    'jarvis/no-parameter-destructuring': 'error',
    'jarvis/no-route-import-in-module': 'error',
    'jarvis/no-server-functions-in-ui': 'error',
    'jarvis/no-service-make': 'error',
    'jarvis/disable-reason': 'error',
    'jarvis/env-through-schema': 'error',
    'jarvis/named-select': 'error',
    'jarvis/suspending-query': 'error',
    'jarvis/query-client-methods': 'error',
    'jarvis/no-numbered-palette': 'error',
    'jarvis/alpha-steps': 'error',
    'jarvis/badge-variant': 'error',
    'jarvis/no-dom-expect-in-wait-for': 'error',
    'jarvis/no-time-zone': 'error',
    'jarvis/jsdoc-only': 'error',
    'jarvis/one-sentence-jsdoc': 'error',
  },
} satisfies OxlintConfig
