import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'
import {PackageRoot} from '../../lib/package-root.ts'

const RULE = 'operator(no-service-make)'

const TOPIC = readFileSync(
  join(PackageRoot.path, 'skills/tooling/deep-modules/effect.md'),
  'utf8'
)

const CLASS = "export class Git extends Context.Service<Git, GitShape>()('k'"

describe('operator/no-service-make', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/option.ts': `${CLASS}, {make}) {}\n`,
        'src/this-make.ts': `${CLASS}) {\n  static readonly layer = Layer.effect(this, this.make)\n}\n`,
        'src/constructor.ts': `${CLASS}) {\n  static readonly layer = Layer.effect(this, make)\n  static readonly layerTest = Layer.effect(this, makeTest)\n}\n`,
        'src/other.ts': [
          "export const Db = Context.Service<Db>('Db')",
          'export class Factory {',
          '  build() {',
          '    return this.make',
          '  }',
          '}',
          '',
        ].join('\n'),
      },
    })
    diagnostics = await lint(project)
  })

  test('a make option on a service class fails', () => {
    expect(codesFor(diagnostics, 'src/option.ts', RULE)).toEqual([RULE])
  })

  test('a Layer over this.make fails', () => {
    expect(codesFor(diagnostics, 'src/this-make.ts', RULE)).toEqual([RULE])
  })

  test('a Layer over an imported constructor, a function-style key and this.make outside a service pass', () => {
    expect(codesFor(diagnostics, 'src/constructor.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/other.ts', RULE)).toEqual([])
  })

  test('the message ends with the topic, and the topic names the rule', () => {
    for (const file of ['src/option.ts', 'src/this-make.ts'])
      expect(messagesFor(diagnostics, file, RULE).at(0)).toEndWith(
        'See the `deep-modules` skill, topic `effect.md`.'
      )
    expect(TOPIC).toContain('`operator/no-service-make`')
  })
})
