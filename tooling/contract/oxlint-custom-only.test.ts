import type {OxlintConfig} from 'oxlint'

import {oxlintConfig} from '@fveracoechea/operator/oxlint'
import {expect, test} from 'bun:test'

/**
 * The settings of a shared config that would turn on a rule outside the
 * `operator/` plugin, which a Consumer Project then could not tell from its
 * own.
 */
function notCustom(config: OxlintConfig) {
  const rules = Object.keys(config.rules ?? {}).filter(
    rule => !rule.startsWith('operator/')
  )
  const settings = (['categories', 'extends', 'overrides', 'plugins'] as const)
    .filter(key => key in config)
    .map(key => `${key}:`)
  const plugins = (config.jsPlugins ?? [])
    .map(plugin => (typeof plugin === 'string' ? plugin : plugin.specifier))
    .filter(specifier => specifier !== '@fveracoechea/operator/oxlint-plugin')
    .map(specifier => `jsPlugins: ${specifier}`)
  return [...rules, ...settings, ...plugins]
}

test('the shared oxlint config turns on only operator/ rules', () => {
  expect(notCustom(oxlintConfig)).toEqual([])
})

test.each<[string, OxlintConfig, string[]]>([
  [
    'a built-in rule',
    {rules: {'operator/disable-reason': 'error', eqeqeq: 'error'}},
    ['eqeqeq'],
  ],
  [
    'an Effect rule',
    {rules: {'effecttsgo/global-date': 'error'}},
    ['effecttsgo/global-date'],
  ],
  ['a category', {categories: {correctness: 'error'}}, ['categories:']],
  ['an override', {overrides: [{files: ['*.ts'], rules: {}}]}, ['overrides:']],
  [
    'a JS plugin that is not operator',
    {
      jsPlugins: [
        '@fveracoechea/operator/oxlint-plugin',
        'eslint-plugin-other',
      ],
    },
    ['jsPlugins: eslint-plugin-other'],
  ],
])('the check fails a shared config with %s', (_, config, found) => {
  expect(notCustom(config)).toEqual(found)
})
