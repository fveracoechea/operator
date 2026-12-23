import plugin from '@fveracoechea/operator/oxlint-plugin'
import {expect, test} from 'bun:test'

/**
 * Every `operator/<rule>` id a Consumer Project may name in its oxlint config,
 * as of 2.7.0, less `no-module-factory`, which 3.0.0 retires, and the three
 * design system color rules, which 4.0.0 retires, each as an accepted break.
 */
const RULE_IDS = [
  'disable-reason',
  'env-through-schema',
  'jsdoc-only',
  'module-entry-imports',
  'named-select',
  'no-client-module-entry',
  'no-dom-expect-in-wait-for',
  'no-route-import-in-module',
  'no-server-functions-in-ui',
  'no-time-zone',
  'one-sentence-jsdoc',
  'query-client-methods',
  'suspending-query',
]

test('the oxlint plugin still has every operator/ rule id', () => {
  expect(plugin.meta?.name).toBe('operator')
  const missing = RULE_IDS.filter(id => !(id in plugin.rules))
  expect(missing).toEqual([])
})
