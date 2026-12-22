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

const RULE = 'operator(module-qualified-names)'

const TOPIC = readFileSync(
  join(PackageRoot.path, 'skills/tooling/deep-modules/effect.md'),
  'utf8'
)

/** A `main.ts` that declares one service class under the given key. */
function service(name: string, key: string) {
  return `export class ${name} extends Context.Service<${name}, ${name}Shape>()('${key}') {}\n`
}

/** An `errors.ts` with one `Schema.TaggedError` class per tag. */
function errors(...tags: string[]) {
  return tags
    .map(
      (tag, index) =>
        `export class E${index} extends Schema.TaggedError<E${index}>()('${tag}', {}) {}\n`
    )
    .join('')
}

describe('operator/module-qualified-names', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'package.json':
          '{"name": "@fveracoechea/operator", "type": "module"}\n',
        'src/modules/git/main.ts': service('Git', 'operator/modules/git/Git'),
        'src/modules/git/errors.ts': [
          errors('Git.GitFailed', 'GitFailed', 'GitHub.GitFailed'),
          "export class Data1 extends Data.TaggedError('Git.Missing') {}",
          "export class Data2 extends Data.TaggedError('Missing') {}",
          '',
        ].join('\n'),
        'src/modules/github/main.ts': service(
          'GitHub',
          'operator/modules/git/GitHub'
        ),
        'src/modules/review/main.ts': service(
          'Review',
          'operator/modules/review/Reviewer'
        ),
        'src/modules/mutation-testing/main.ts': service(
          'MutationTesting',
          '@fveracoechea/operator/modules/mutation-testing/MutationTesting'
        ),
        'src/modules/chat/main.ts': 'export const Chat = {}\n',
        'src/modules/chat/main.server.ts': service(
          'ServerChat',
          'operator/modules/chat/ServerChat'
        ),
        'src/modules/chat/errors.ts': errors('Chat.Closed', 'ServerChat.Lost'),
        'src/modules/workflow/main.ts': service(
          'Workflow',
          'operator/modules/workflow/Workflow'
        ),
        'src/modules/workflow/step-records/main.ts': service(
          'StepRecords',
          'operator/modules/workflow/step-records/StepRecords'
        ),
        'src/modules/workflow/step-records/errors.ts': errors(
          'StepRecords.Corrupt',
          'Workflow.Missing'
        ),
        'src/modules/agent-host/errors.ts': errors(
          'AgentHost.Failed',
          'Host.Failed'
        ),
        'src/modules/movie/main.ts':
          'export const MOVIE_TIMEOUT = 500\nexport const Movie = {}\n',
        'src/modules/movie/errors.ts': errors(
          'Movie.Failed',
          'MOVIE_TIMEOUT.Failed',
          'Failed'
        ),
        'src/modules/scm/main.ts':
          "class GitHub extends Context.Service<GitHub, GitHubShape>()('operator/modules/scm/GitHub') {}\nexport {GitHub}\n",
        'src/modules/scm/errors.ts': errors('GitHub.Failed', 'Failed'),
        'src/modules/git/make.ts': service('Local', 'local/Local'),
        'src/lib/errors.ts': errors('Plain'),
      },
    })
    diagnostics = await lint(project)
  })

  test('an error tag qualified by its module class name passes, and an unqualified one or one qualified by another module fails', () => {
    const messages = messagesFor(diagnostics, 'src/modules/git/errors.ts', RULE)
    expect(messages).toHaveLength(3)
    expect(messages.join('\n')).toContain('`GitFailed`')
    expect(messages.join('\n')).toContain('`GitHub.GitFailed`')
    expect(messages.join('\n')).toContain('`Missing`')
    expect(messages.join('\n')).not.toContain('error tag `Git.GitFailed`')
  })

  test('a tag may start with any class the folder or its parent module exports', () => {
    for (const file of [
      'src/modules/chat/errors.ts',
      'src/modules/workflow/step-records/errors.ts',
    ])
      expect(codesFor(diagnostics, file, RULE)).toEqual([])
  })

  test('a module with no entry yet takes its folder name as the class name', () => {
    const messages = messagesFor(
      diagnostics,
      'src/modules/agent-host/errors.ts',
      RULE
    )
    expect(messages).toHaveLength(1)
    expect(messages.at(0)).toContain('error tag `Host.Failed`')
  })

  test('an all-caps constant above the interface object is not the class name', () => {
    const messages = messagesFor(
      diagnostics,
      'src/modules/movie/errors.ts',
      RULE
    )
    expect(messages).toHaveLength(2)
    expect(messages.at(0)).toContain('error tag `MOVIE_TIMEOUT.Failed`')
    expect(messages.at(1)).toContain('error tag `Failed`')
    expect(messages.at(1)).toContain('as in `Movie.Failed`')
  })

  test('a class exported in a list after its declaration is the class name', () => {
    const messages = messagesFor(diagnostics, 'src/modules/scm/errors.ts', RULE)
    expect(messages).toHaveLength(1)
    expect(messages.at(0)).toContain('as in `GitHub.Failed`')
  })

  test('a service key of the form <package>/modules/<module>/<Class> passes', () => {
    for (const file of [
      'src/modules/git/main.ts',
      'src/modules/chat/main.server.ts',
      'src/modules/workflow/main.ts',
      'src/modules/workflow/step-records/main.ts',
    ])
      expect(codesFor(diagnostics, file, RULE)).toEqual([])
  })

  test.each([
    ['src/modules/github/main.ts', 'operator/modules/github/GitHub'],
    ['src/modules/review/main.ts', 'operator/modules/review/Review'],
    [
      'src/modules/mutation-testing/main.ts',
      'operator/modules/mutation-testing/MutationTesting',
    ],
  ])(
    '%s has a key of another folder, class or form, and fails',
    (file, key) => {
      const messages = messagesFor(diagnostics, file, RULE)
      expect(messages).toHaveLength(1)
      expect(messages.at(0)).toContain(`key \`${key}\``)
    }
  )

  test('only module entries and module errors files are checked', () => {
    expect(codesFor(diagnostics, 'src/modules/git/make.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/lib/errors.ts', RULE)).toEqual([])
  })

  test('the message ends with the topic, and the topic names the rule', () => {
    for (const file of [
      'src/modules/git/errors.ts',
      'src/modules/review/main.ts',
    ])
      expect(messagesFor(diagnostics, file, RULE).at(0)).toEndWith(
        'See the `deep-modules` skill, topic `effect.md`.'
      )
    expect(TOPIC).toContain('`operator/module-qualified-names`')
  })
})

describe('operator/module-qualified-names, in a project with an unscoped name', () => {
  test('the key starts with the package name', async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'package.json': '{"name": "cerebro", "type": "module"}\n',
        'src/modules/chat/main.server.ts': service(
          'ServerChat',
          'cerebro/modules/chat/ServerChat'
        ),
        'src/modules/auth/main.ts': service(
          'Auth',
          'operator/modules/auth/Auth'
        ),
      },
    })
    const diagnostics = await lint(project)
    expect(
      codesFor(diagnostics, 'src/modules/chat/main.server.ts', RULE)
    ).toEqual([])
    const messages = messagesFor(diagnostics, 'src/modules/auth/main.ts', RULE)
    expect(messages).toHaveLength(1)
    expect(messages.at(0)).toContain('key `cerebro/modules/auth/Auth`')
  })
})
