import plugin from '@terzo-ai/jarvis/oxlint-plugin'
import {expect, test} from 'bun:test'

/**
 * Every `jarvis/<rule>` id a Consumer Project may name in its oxlint config, as
 * of 2.7.0, less `no-module-factory`, which 3.0.0 retires as an accepted break.
 */
const RULE_IDS = [
  'alpha-steps',
  'badge-variant',
  'disable-reason',
  'env-through-schema',
  'jsdoc-only',
  'module-entry-imports',
  'named-select',
  'no-client-module-entry',
  'no-dom-expect-in-wait-for',
  'no-numbered-palette',
  'no-route-import-in-module',
  'no-server-functions-in-ui',
  'no-time-zone',
  'one-sentence-jsdoc',
  'query-client-methods',
  'suspending-query',
]

test('the oxlint plugin still has every jarvis/ rule id', () => {
  expect(plugin.meta?.name).toBe('jarvis')
  const missing = RULE_IDS.filter(id => !(id in plugin.rules))
  expect(missing).toEqual([])
})
