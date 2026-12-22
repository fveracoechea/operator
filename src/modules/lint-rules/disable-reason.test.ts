import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const RULE = 'operator(disable-reason)'
const ENTRY = 'operator(module-entry-imports)'

const PRIVATE = "import {x} from './live-turn/machine'"

/** A file in `chat/ui` that reaches into its `live-turn` sub-module. */
function importer(file: string) {
  return `src/modules/chat/ui/${file}.ts`
}

describe('operator/disable-reason', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/modules/chat/ui/live-turn/machine.ts': 'export const x = 1\n',
        [importer('next-line')]:
          `// oxlint-disable-next-line operator/module-entry-imports\n${PRIVATE}\nexport {x}\n`,
        [importer('empty-reason')]:
          `// oxlint-disable-next-line operator/module-entry-imports --\n${PRIVATE}\nexport {x}\n`,
        [importer('same-line')]:
          `${PRIVATE} // oxlint-disable-line operator/module-entry-imports\nexport {x}\n`,
        [importer('block')]:
          `/* oxlint-disable operator/module-entry-imports */\n${PRIVATE}\nexport {x}\n`,
        [importer('eslint-prefix')]:
          `// eslint-disable-next-line eqeqeq, operator/module-entry-imports\n${PRIVATE}\nexport {x}\n`,
        [importer('spaces-only')]:
          `// oxlint-disable-next-line operator/module-entry-imports --   \n${PRIVATE}\nexport {x}\n`,
        [importer('no-space')]:
          `// oxlint-disable-next-line operator/module-entry-imports --why\n${PRIVATE}\nexport {x}\n`,
        [importer('every-rule')]:
          `// oxlint-disable-next-line\n${PRIVATE}\nexport {x}\n`,
        [importer('with-reason')]:
          `// oxlint-disable-next-line operator/module-entry-imports -- the machine test reads the raw actions\n${PRIVATE}\nexport {x}\n`,
        [importer('block-with-reason')]:
          `/* oxlint-disable operator/module-entry-imports -- a fixture of the old layout */\n${PRIVATE}\nexport {x}\n`,
        'src/other-rule.ts':
          '// oxlint-disable-next-line no-console\nconsole.log(1)\n',
        'src/enable.ts': '// oxlint-enable operator/module-entry-imports\n',
      },
    })
    diagnostics = await lint(project)
  })

  test('a disable of an operator rule with no reason fails, in every form', () => {
    for (const file of [
      'next-line',
      'empty-reason',
      'spaces-only',
      'no-space',
      'same-line',
      'block',
      'eslint-prefix',
    ])
      expect(codesFor(diagnostics, importer(file))).toEqual([RULE])
  })

  test("a disable that names no rule is not this rule's job", () => {
    expect(codesFor(diagnostics, importer('every-rule'), RULE)).toEqual([])
  })

  test('a disable with a reason after -- passes, and still hides the error', () => {
    expect(codesFor(diagnostics, importer('with-reason'))).toEqual([])
    expect(codesFor(diagnostics, importer('block-with-reason'))).toEqual([])
  })

  test('a disable of a rule from another plugin, and an enable, need no reason', () => {
    expect(codesFor(diagnostics, 'src/other-rule.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/enable.ts', RULE)).toEqual([])
  })

  test('the message shows the comment as written, with a reason, and ends with its pointer', () => {
    const [line] = messagesFor(diagnostics, importer('next-line'), RULE)
    expect(line).toContain(
      '`// oxlint-disable-next-line operator/module-entry-imports -- <reason>`'
    )
    expect(line).toEndWith('See the `no-comments` skill, section `Directives`.')
    expect(messagesFor(diagnostics, importer('block'), RULE)[0]).toContain(
      '`/* oxlint-disable operator/module-entry-imports -- <reason> */`'
    )
    expect(
      messagesFor(diagnostics, importer('eslint-prefix'), RULE)[0]
    ).toContain(
      '`// eslint-disable-next-line eqeqeq, operator/module-entry-imports -- <reason>`'
    )
  })

  test('the disabled error stays hidden, so only the missing reason shows', () => {
    expect(codesFor(diagnostics, importer('next-line'), ENTRY)).toEqual([])
  })
})
