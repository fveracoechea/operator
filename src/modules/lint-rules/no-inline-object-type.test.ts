import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {
  codesFor,
  consumerProject,
  fix,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'
import {PackageRoot} from '../../lib/package-root.ts'

const RULE = 'operator(no-inline-object-type)'

const TOPIC = readFileSync(
  join(PackageRoot.path, 'skills/tooling/deep-modules/interface-design.md'),
  'utf8'
)

const FILES: Record<string, string> = {
  'src/modules/git/main.ts': [
    'export interface GitShape {',
    '  readonly mergeBase: (input: {cwd: string; base: string}) => Effect.Effect<Sha>',
    '  run(input: {args: {list: string[]}}): Effect.Effect<string>',
    '  readonly status: () => Effect.Effect<{clean: boolean}>',
    '  readonly log: (input: LogInput) => Effect.Effect<LogResult>',
    '  readonly settings: {depth: number}',
    '}',
    '',
  ].join('\n'),
  'src/modules/git/options.ts':
    'export interface GitOptions {\n  readonly run: (input: {args: string[]}) => void\n}\n',
  'src/function.ts':
    'export function mergeBase(input: {cwd: string}) {\n  return input.cwd\n}\n',
  'src/optional.ts':
    'export function list(input?: {limit: number}) {\n  return input?.limit\n}\n',
  'src/effect-fn.ts':
    "export const run = Effect.fn('Git.run')(function* (input: {args: string[]}) {\n  return input.args\n})\n",
  'src/const-arrow.ts':
    'export const head = (input: {rows: string[]}) => input.rows[0]\n',
  'src/method.ts':
    'export const Selectors = {\n  byId(input: {id: string}) {\n    return input.id\n  },\n}\n',
  'src/passes.ts': [
    'export const ids = rows.map((row: {id: string}) => row.id)',
    'export function mergeBase(input: MergeBaseInput): {sha: string} {',
    '  const local: {sha: string} = {sha: input.base}',
    '  return local',
    '}',
    '',
  ].join('\n'),
}

describe('operator/no-inline-object-type', () => {
  let diagnostics: Diagnostic[] = []
  let fixed: Record<string, string> = {}

  beforeAll(async () => {
    const [linted, fixes] = await Promise.all([
      consumerProject({config: spreadConfig(), files: FILES}).then(lint),
      consumerProject({config: spreadConfig(), files: FILES}).then(fix),
    ])
    diagnostics = linted
    fixed = fixes
  })

  test('a Shape method with an object type in its input or result fails once per type, and a named type or a property passes', () => {
    expect(codesFor(diagnostics, 'src/modules/git/main.ts', RULE)).toEqual([
      RULE,
      RULE,
      RULE,
    ])
  })

  test('an interface whose name does not end in Shape passes', () => {
    expect(codesFor(diagnostics, 'src/modules/git/options.ts', RULE)).toEqual(
      []
    )
  })

  test.each([
    'src/function.ts',
    'src/optional.ts',
    'src/effect-fn.ts',
    'src/const-arrow.ts',
    'src/method.ts',
  ])('%s types a named parameter inline and fails', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test('an inline callback, a named parameter type and an object type in the body pass', () => {
    expect(codesFor(diagnostics, 'src/passes.ts', RULE)).toEqual([])
  })

  test('offers no fix', () => {
    expect(fixed).toEqual(FILES)
  })

  test('the message ends with the topic, and the topic names the rule', () => {
    expect(messagesFor(diagnostics, 'src/function.ts', RULE).at(0)).toEndWith(
      'See the `deep-modules` skill, topic `interface-design.md`.'
    )
    expect(TOPIC).toContain('`operator/no-inline-object-type`')
  })
})
