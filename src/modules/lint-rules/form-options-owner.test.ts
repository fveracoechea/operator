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

const RULE = 'operator(form-options-owner)'

const TOPIC = readFileSync(
  join(PackageRoot.path, 'skills/tooling/deep-modules/sub-modules.md'),
  'utf8'
)

const GROUP = [
  "import {formOptions as tanstackFormOptions} from '@tanstack/react-form'",
  'export const formOptions = {',
  '  create() {',
  "    return tanstackFormOptions({defaultValues: {name: ''}})",
  '  },',
  '}',
  '',
].join('\n')

function hookForm(source: string) {
  return `import {useForm} from '${source}'\nexport const form = useForm({defaultValues: {email: ''}})\n`
}

describe('operator/form-options-owner, in the default layout', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/modules/contacts/form-options.ts': GROUP,
        'src/modules/billing/form-options/main.ts': GROUP,
        'src/modules/billing/form-options/edit.ts': GROUP,
        'src/lib/form-options.ts': GROUP,
        'src/modules/contacts/ui/create-form.tsx':
          "import {formOptions} from '@tanstack/react-form'\nexport const options = formOptions({defaultValues: {name: ''}})\n",
        'src/modules/contacts/ui/namespace.tsx':
          "import * as TanStackForm from '@tanstack/react-form'\nexport const options = TanStackForm.formOptions({})\n",
        'src/routes/login.tsx': [
          "import {useForm} from '@tanstack/react-form'",
          'export function Login() {',
          "  const form = useForm({defaultValues: {email: ''}, onSubmit: submit})",
          '  const app = Form.useAppForm({defaultValues: {}, onSubmit: submit})',
          '  return [form, app]',
          '}',
          '',
        ].join('\n'),
        'src/modules/contacts/ui/edit-form.tsx': [
          "import {formOptions} from '../form-options'",
          'export function EditForm() {',
          '  return Form.useAppForm({',
          '    ...formOptions.create(),',
          '    onSubmit: submit,',
          '  })',
          '}',
          'export const other = Contact.formOptions.create()',
          '',
        ].join('\n'),
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    'src/modules/contacts/form-options.ts',
    'src/modules/billing/form-options/main.ts',
  ])('%s owns the group and passes', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([])
  })

  test.each([
    'src/modules/billing/form-options/edit.ts',
    'src/lib/form-options.ts',
    'src/modules/contacts/ui/create-form.tsx',
    'src/modules/contacts/ui/namespace.tsx',
  ])('%s calls formOptions outside the group and fails', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test('inline defaultValues in useForm or useAppForm fail', () => {
    expect(codesFor(diagnostics, 'src/routes/login.tsx', RULE)).toEqual([
      RULE,
      RULE,
    ])
  })

  test('a form that spreads a group entry passes', () => {
    expect(
      codesFor(diagnostics, 'src/modules/contacts/ui/edit-form.tsx', RULE)
    ).toEqual([])
  })

  test("another package's useForm and a test file pass", async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/routes/hook-form.tsx': hookForm('react-hook-form'),
        'src/routes/namespace.tsx':
          "import * as HookForm from 'react-hook-form'\nexport const form = HookForm.useForm({defaultValues: {}})\n",
        'src/routes/login.test.tsx': hookForm('@tanstack/react-form'),
        'src/routes/wrapped.tsx': hookForm('../lib/forms'),
        'src/lib/forms.ts':
          'export function useForm(options: object) {\n  return options\n}\n',
      },
    })
    const found = await lint(project)
    for (const file of [
      'src/routes/hook-form.tsx',
      'src/routes/namespace.tsx',
      'src/routes/login.test.tsx',
    ])
      expect(codesFor(found, file, RULE)).toEqual([])
    expect(codesFor(found, 'src/routes/wrapped.tsx', RULE)).toEqual([RULE])
  })

  test('each message ends with the topic, and the topic names the rule', () => {
    for (const file of ['src/lib/form-options.ts', 'src/routes/login.tsx'])
      expect(messagesFor(diagnostics, file, RULE).at(0)).toEndWith(
        'See the `deep-modules` skill, topic `sub-modules.md`.'
      )
    expect(TOPIC).toContain('`operator/form-options-owner`')
  })
})

describe('operator/form-options-owner, in a layout from settings.operator', () => {
  test('the group lives below the project modules root', async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {operator: {modulesRoot: 'app/features'}},
      }),
      files: {
        'app/features/contacts/form-options.ts': GROUP,
        'src/modules/contacts/form-options.ts': GROUP,
      },
    })
    const diagnostics = await lint(project)
    expect(
      codesFor(diagnostics, 'app/features/contacts/form-options.ts', RULE)
    ).toEqual([])
    expect(
      codesFor(diagnostics, 'src/modules/contacts/form-options.ts', RULE)
    ).toEqual([RULE])
  })
})
