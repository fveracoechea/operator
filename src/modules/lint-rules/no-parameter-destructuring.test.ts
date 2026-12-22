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

const RULE = 'operator(no-parameter-destructuring)'

const TOPIC = readFileSync(
  join(PackageRoot.path, 'skills/tooling/deep-modules/interface-design.md'),
  'utf8'
)

const FILES: Record<string, string> = {
  'src/declaration.ts':
    'export function decide({state, event}: DecideInput) {\n  return [state, event]\n}\n',
  'src/component.tsx':
    'export function ReviewList({items}: ReviewListProps) {\n  return <p>{items.length}</p>\n}\n',
  'src/array.ts':
    'export function first([head]: string[]) {\n  return head\n}\n',
  'src/default.ts':
    'export function page({limit}: PageInput = {}) {\n  return limit\n}\n',
  'src/method.ts':
    'export const Selectors = {\n  byId({id}: ByIdInput) {\n    return id\n  },\n  name: function ({name}: NameInput) {\n    return name\n  },\n}\n',
  'src/effect-fn.ts':
    "export const mergeBase = Effect.fn('Git.mergeBase')(function* ({cwd}: MergeBaseInput) {\n  return cwd\n})\n",
  'src/const-arrow.ts': 'export const total = ({a, b}: Pair) => a + b\n',
  'src/named-callback.ts':
    'function toTitle({title}: Item) {\n  return title\n}\nexport const titles = items.map(toTitle)\n',
  'src/bound.ts':
    'export function clash({a}: Pair) {\n  const input = a\n  return input\n}\n',
  'src/outer-name.ts':
    'const input = 1\nexport function shadow({a}: Pair) {\n  return a + input\n}\n',
  'src/two.ts':
    'export function both({a}: Pair, {b}: Pair) {\n  return a + b\n}\n',
  'src/directive.ts':
    "export function action({id}: ActionInput) {\n  'use server'\n  return id\n}\n",
  'src/directives.tsx':
    'export function Chart({rows}: ChartProps) {\n  "use client";\n  "use no memo";\n  return rows\n}\n',
  'src/directive-only.ts':
    "export function mark({id}: MarkInput) {\n  'use no memo'\n}\n",
  'src/one-line.ts': 'export function pick({a}: Pair) { return a }\n',
  'src/directive-one-line.ts':
    "export function act({a}: Pair) { 'use server'; return a }\n",
  'src/other-default.ts':
    'export function scale({a}: Pair, b = a) {\n  return a + b\n}\n',
  'src/predicate.ts':
    'export function isReady({a}: Pair): a is Ready {\n  return a.ready\n}\n',
  'src/asserts.ts':
    'export function assertReady({a}: Pair): asserts a {\n  check(a)\n}\n',
  'src/return-typeof.ts':
    'export function same({a}: Pair): typeof a {\n  return a\n}\n',
  'src/callbacks.ts': [
    'export const ids = rows.map(({id}) => id)',
    'export const server = serve({fetch({url}: Request) {\n  return url\n}})',
    "export const run = Effect.fn('X.run')(function* (input: RunInput) {\n  return input\n}, Effect.tap(({a}) => a))",
    'export const done = Match.valueTags(state, {Done: ({result}) => result})',
    'export const typed = serve({fetch({url}: Request) {\n  return url\n}} satisfies Options)',
    'export const cast = serve({fetch({url}: Request) {\n  return url\n}} as Options)',
    '',
  ].join('\n'),
  'src/plain.ts':
    'export function decide(input: DecideInput) {\n  const {state} = input\n  return state\n}\n',
  'src/data-callbacks.tsx': [
    'export const columns = [{cell: ({row}) => row.id}]',
    'export const typed = [{cell: ({row}) => row.id}] satisfies Column[]',
    'export function handlers() {\n  return {onSuccess: ({id}) => id}\n}',
    'export const options = () => ({onError: ({message}) => message})',
    'export const nested = () => ({query: {select: ({rows}) => rows}})',
    '',
  ].join('\n'),
}

describe('operator/no-parameter-destructuring', () => {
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

  test.each([
    'src/declaration.ts',
    'src/component.tsx',
    'src/array.ts',
    'src/default.ts',
    'src/effect-fn.ts',
    'src/const-arrow.ts',
    'src/named-callback.ts',
    'src/bound.ts',
    'src/outer-name.ts',
    'src/directive.ts',
    'src/directives.tsx',
    'src/directive-only.ts',
    'src/one-line.ts',
    'src/directive-one-line.ts',
    'src/other-default.ts',
    'src/predicate.ts',
    'src/asserts.ts',
    'src/return-typeof.ts',
  ])('%s destructures a named signature and fails', file => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test('each destructured method and parameter fails on its own', () => {
    expect(codesFor(diagnostics, 'src/method.ts', RULE)).toEqual([RULE, RULE])
    expect(codesFor(diagnostics, 'src/two.ts', RULE)).toEqual([RULE, RULE])
  })

  test('an inline callback and a named parameter pass', () => {
    expect(codesFor(diagnostics, 'src/callbacks.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/plain.ts', RULE)).toEqual([])
  })

  test('the fix names the parameter input and destructures it in the body', () => {
    expect(fixed['src/declaration.ts']).toBe(
      'export function decide(input: DecideInput) {\n  const {state, event} = input\n  return [state, event]\n}\n'
    )
    expect(fixed['src/array.ts']).toBe(
      'export function first(input: string[]) {\n  const [head] = input\n  return head\n}\n'
    )
    expect(fixed['src/default.ts']).toBe(
      'export function page(input: PageInput = {}) {\n  const {limit} = input\n  return limit\n}\n'
    )
    expect(fixed['src/effect-fn.ts']).toBe(
      "export const mergeBase = Effect.fn('Git.mergeBase')(function* (input: MergeBaseInput) {\n  const {cwd} = input\n  return cwd\n})\n"
    )
  })

  test('the fix names a component parameter props', () => {
    expect(fixed['src/component.tsx']).toBe(
      'export function ReviewList(props: ReviewListProps) {\n  const {items} = props\n  return <p>{items.length}</p>\n}\n'
    )
  })

  test('the fix gives an arrow with an expression body a block', () => {
    expect(fixed['src/const-arrow.ts']).toBe(
      'export const total = (input: Pair) => {\n  const {a, b} = input\n  return a + b\n}\n'
    )
  })

  test('the fix keeps the indentation of an object method', () => {
    expect(fixed['src/method.ts']).toBe(
      'export const Selectors = {\n  byId(input: ByIdInput) {\n    const {id} = input\n    return id\n  },\n  name: function (input: NameInput) {\n    const {name} = input\n    return name\n  },\n}\n'
    )
  })

  test('the fix keeps a directive prologue first in the body', () => {
    expect(fixed['src/directive.ts']).toBe(
      "export function action(input: ActionInput) {\n  'use server'\n  const {id} = input\n  return id\n}\n"
    )
    expect(fixed['src/directives.tsx']).toBe(
      'export function Chart(props: ChartProps) {\n  "use client";\n  "use no memo";\n  const {rows} = props\n  return rows\n}\n'
    )
    expect(fixed['src/directive-only.ts']).toBe(
      "export function mark(input: MarkInput) {\n  'use no memo'\n  const {id} = input\n}\n"
    )
  })

  test('the fix stays on the line of a one-line body', () => {
    expect(fixed['src/one-line.ts']).toBe(
      'export function pick(input: Pair) { const {a} = input; return a }\n'
    )
    expect(fixed['src/directive-one-line.ts']).toBe(
      "export function act(input: Pair) { 'use server'; const {a} = input; return a }\n"
    )
  })

  test('no fix when the signature reads a destructured name outside the pattern', () => {
    for (const file of [
      'src/other-default.ts',
      'src/predicate.ts',
      'src/asserts.ts',
      'src/return-typeof.ts',
    ])
      expect(fixed[file]).toBe(FILES[file])
  })

  test('no fix when the name is already bound or more than one parameter is destructured', () => {
    for (const file of ['src/bound.ts', 'src/outer-name.ts', 'src/two.ts'])
      expect(fixed[file]).toBe(FILES[file])
  })

  test('a callback in a column array or a returned object passes and is not rewritten', () => {
    expect(codesFor(diagnostics, 'src/data-callbacks.tsx', RULE)).toEqual([])
    expect(fixed['src/data-callbacks.tsx']).toBe(
      FILES['src/data-callbacks.tsx']
    )
  })

  test('the message ends with the topic, and the topic names the rule', () => {
    expect(
      messagesFor(diagnostics, 'src/declaration.ts', RULE).at(0)
    ).toEndWith('See the `deep-modules` skill, topic `interface-design.md`.')
    expect(TOPIC).toContain('`operator/no-parameter-destructuring`')
  })
})
