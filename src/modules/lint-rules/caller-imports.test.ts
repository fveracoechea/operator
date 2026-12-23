import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const CALLERS = 'operator(caller-imports)'

const LAYOUT = {
  callerRoots: ['src/commands', 'src/hooks', 'src/workflows'],
  workflowRoots: ['src/workflows'],
  workflowCallers: ['src/cli.ts', 'src/opencode-server.ts'],
  exclusions: ['src/modules/git/generated'],
}

/** Each importer, what it imports, and the reason it fails, if it does. */
const CASES: [string, string, string | undefined][] = [
  [
    'src/modules/git/to-command.ts',
    '../../commands/structure',
    'A module never imports a caller',
  ],
  [
    'src/modules/git/to-workflow.ts',
    '../../workflows/review',
    'import a Workflow',
  ],
  [
    'src/commands/to-hook.ts',
    '../hooks/format',
    'never imports another caller',
  ],
  ['src/commands/to-command.ts', './structure', 'never imports another caller'],
  ['src/commands/to-workflow.ts', '../workflows/review', 'import a Workflow'],
  ['src/workflows/to-workflow.ts', './review', 'import a Workflow'],
  ['src/oxlint.ts', './workflows/review', 'import a Workflow'],
  ['tooling/to-workflow.ts', '../src/workflows/review', 'import a Workflow'],
  ['src/hooks/to-module.ts', '../modules/git/main', undefined],
  [
    'src/modules/git/generated/to-command.ts',
    '../../../commands/structure',
    undefined,
  ],
  [
    'src/modules/git/generated/to-workflow.ts',
    '../../../workflows/review',
    undefined,
  ],
  ['src/workflows/to-module.ts', '../modules/git/main', undefined],
  ['src/cli.ts', './workflows/review', undefined],
  ['src/cli.ts', './commands/structure', undefined],
  ['src/opencode-server.ts', './workflows/review', undefined],
  ['src/workflows/review.test.ts', './review', undefined],
  ['src/commands/structure.test.ts', './structure', undefined],
]

describe('operator/caller-imports', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const files: Record<string, string> = {
      'src/modules/git/main.ts': 'export const Git = {}\n',
      'src/commands/structure.ts': 'export const structure = 1\n',
      'src/hooks/format.ts': 'export const format = 1\n',
      'src/workflows/review.ts': 'export const review = 1\n',
    }
    for (const [file, specifier] of CASES)
      files[file] = `${files[file] ?? ''}import '${specifier}'\n`
    const project = await consumerProject({
      config: spreadConfig({settings: {operator: LAYOUT}}),
      files,
    })
    diagnostics = await lint(project)
  })

  test.each(
    CASES.map(([file, specifier, reason]) => ({file, specifier, reason}))
  )('$file importing $specifier fails for: $reason', ({file, reason}) => {
    const messages = messagesFor(diagnostics, file, CALLERS)
    if (reason === undefined) expect(messages).toEqual([])
    else {
      expect(messages).toHaveLength(1)
      expect(messages[0]).toContain(reason)
    }
  })

  test('a project with no caller roots gets no finding', async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/workflows/review.ts': 'export const review = 1\n',
        'src/modules/git/main.ts':
          "import '../../workflows/review'\nexport const Git = {}\n",
      },
    })
    expect(
      codesFor(await lint(project), 'src/modules/git/main.ts', CALLERS)
    ).toEqual([])
  })

  test('a bare import of a caller root or a Workflow root fails as its index file does', async () => {
    const project = await consumerProject({
      config: spreadConfig({settings: {operator: LAYOUT}}),
      files: {
        'src/commands/index.ts': 'export const commands = 1\n',
        'src/workflows/index.ts': 'export const workflows = 1\n',
        'src/modules/git/to-commands.ts': "import '../../commands'\n",
        'src/oxlint.ts': "import './workflows'\n",
        'src/cli.ts': "import './workflows'\nimport './commands'\n",
      },
    })
    const found = await lint(project)
    const fromModule = messagesFor(
      found,
      'src/modules/git/to-commands.ts',
      CALLERS
    )
    const fromFile = messagesFor(found, 'src/oxlint.ts', CALLERS)
    expect(fromModule).toHaveLength(1)
    expect(fromModule[0]).toContain('A module never imports a caller')
    expect(fromFile).toHaveLength(1)
    expect(fromFile[0]).toContain('import a Workflow')
    expect(codesFor(found, 'src/cli.ts', CALLERS)).toEqual([])
  })

  test('a type import of a caller fails as a value import does', async () => {
    const project = await consumerProject({
      config: spreadConfig({settings: {operator: LAYOUT}}),
      files: {
        'src/commands/structure.ts':
          'export interface Flags {\n  json: boolean\n}\n',
        'src/workflows/review.ts': 'export type Review = string\n',
        'src/modules/git/to-command.ts':
          "import type {Flags} from '../../commands/structure'\nexport type Probe = Flags\n",
        'src/commands/to-workflow.ts':
          "import {type Review} from '../workflows/review'\nexport type Probe = Review\n",
      },
    })
    const found = await lint(project)
    for (const file of [
      'src/modules/git/to-command.ts',
      'src/commands/to-workflow.ts',
    ])
      expect(codesFor(found, file, CALLERS)).toEqual([CALLERS])
  })

  test('each message ends with the topic that explains the fix', async () => {
    for (const file of [
      'src/modules/git/to-command.ts',
      'src/commands/to-hook.ts',
      'src/oxlint.ts',
    ])
      expect(messagesFor(diagnostics, file, CALLERS).at(0)).toEndWith(
        'See the `deep-modules` skill, topic `module-shape.md`.'
      )
    expect(
      await Bun.file('skills/tooling/deep-modules/module-shape.md').text()
    ).toContain('`operator/caller-imports`')
  })
})
