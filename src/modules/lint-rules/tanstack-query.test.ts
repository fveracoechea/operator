import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  guidanceTopic,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const SELECT = 'operator(named-select)'
const SUSPEND = 'operator(suspending-query)'
const METHODS = 'operator(query-client-methods)'

describe('the TanStack Query rules', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/inline-arrow.ts':
          'export const read = useSuspenseQuery({...options, select: data => data.rows})\n',
        'src/inline-function.ts':
          'export const read = $.hub.version({select: function pick(data: {rows: number}) {\n  return data.rows\n}})\n',
        'src/named.ts':
          'export const read = useSuspenseQuery({...options, select: Selector.hub.rows()})\n',
        'src/prisma-shape.ts':
          'export const rows = db.find({select: {id: true}})\n',
        'src/use-query.tsx':
          'export function Me() {\n  const me = useQuery(options)\n  return <p>{me.data}</p>\n}\n',
        'src/use-infinite.ts':
          'export const pages = ReactQuery.useInfiniteQuery(options)\n',
        'src/use-queries.ts':
          "import {useQueries} from '@tanstack/react-query'\nexport const results = useQueries({queries: [tasks, comments]})\n",
        'src/aliased-group.ts':
          "import {useQueries as useGroup} from '@tanstack/react-query'\nexport const results = useGroup({queries: [tasks, comments]})\n",
        'src/const-group.ts': [
          "import {useQueries as imported} from '@tanstack/react-query'",
          'const useGroup = imported',
          'const read = useGroup',
          'export const results = read({queries: [tasks, comments]})',
        ].join('\n'),
        'src/namespaced-group.ts':
          "import * as Query from '@tanstack/react-query'\nexport const results = Query.useQueries({queries: [tasks, comments]})\n",
        'src/destructured-group.ts': [
          "import * as Query from '@tanstack/react-query'",
          'const namespace = Query',
          'const {useQueries: useGroup, useSuspenseQueries: useSuspenseGroup} = namespace',
          'export const results = useGroup({queries: [tasks, comments]})',
          'export const suspending = useSuspenseGroup({queries: [tasks, comments]})',
        ].join('\n'),
        'src/computed-group.ts': [
          "import * as Query from '@tanstack/react-query'",
          'const {[`useQueries`]: useGroup} = Query',
          'export const first = Query[`useQueries`]({queries: [tasks]})',
          'export const second = useGroup({queries: [comments]})',
          'export const dynamic = Query[`use${suffix}`]()',
        ].join('\n'),
        'src/const-key-group.ts': [
          "import * as Query from '@tanstack/react-query'",
          "const hook = 'useQueries'",
          'export const result = Query[hook]({queries: [tasks]})',
          'export function shadowed(hook: "useSuspenseQueries") {',
          '  return Query[hook]({queries: [tasks]})',
          '}',
          "let mutable = 'useQueries'",
          "mutable = 'useSuspenseQueries'",
          'export const dynamic = Query[mutable]({queries: [tasks]})',
          "const [unresolved] = 'useQueries'",
          'export const destructured = Query[unresolved]()',
        ].join('\n'),
        'src/commonjs-group.cjs': [
          "const Query = require('@tanstack/react-query')",
          "const {useQueries: useGroup} = require('@tanstack/react-query')",
          'Query.useQueries({queries: [tasks]})',
          'useGroup({queries: [comments]})',
          "require('@tanstack/react-query').useQueries({queries: [tasks, comments]})",
        ].join('\n'),
        'src/late-required-group.cjs': [
          'function read() {',
          '  return useGroup({queries: [tasks]})',
          '}',
          "const {useQueries: useGroup} = require('@tanstack/\\x72eact-query')",
          'read()',
        ].join('\n'),
        'src/late-imported-group.ts': [
          'const read = useGroup',
          'export const results = read({queries: [tasks]})',
          "import {useQueries as useGroup} from '@tanstack/\\x72eact-query'",
        ].join('\n'),
        'src/default-parameter-group.ts': [
          "import {useQueries as useGroup} from '@tanstack/react-query'",
          'export function read(results = useGroup({queries: [tasks]})) {',
          '  const useGroup = localRead',
          '  return [results, useGroup()]',
          '}',
        ].join('\n'),
        'src/other-commonjs-group.cjs': [
          "const Query = require('./queries.cjs')",
          'Query.useQueries()',
          'function local(require) {',
          "  return require('@tanstack/react-query').useQueries()",
          '}',
        ].join('\n'),
        'src/local-group.ts':
          "import {QueryClient} from '@tanstack/react-query'\nimport {useQueries} from './queries.ts'\nexport const results = useQueries(new QueryClient())\n",
        'src/local-namespace-group.ts':
          "import * as Query from './queries.ts'\nexport const results = Query.useQueries()\n",
        'src/queries.ts': 'export function useQueries() { return [] }\n',
        'src/query-barrel.ts':
          "export {useQueries} from '@tanstack/react-query'\n",
        'src/barrel-group.ts': [
          "import {useQueries} from './query-barrel.ts'",
          "import {QueryClient} from '@tanstack/react-query'",
          'export const results = useQueries(new QueryClient())',
        ].join('\n'),
        'src/unrelated-alias-group.ts': [
          "import {useQueries as imported} from '@tanstack/react-query'",
          'let reassigned = imported',
          'reassigned = localRead',
          'const read = reassigned',
          'const {useQueries: localGroup} = {useQueries: localRead}',
          'const first = second',
          'const second = first',
          'export const results = [read(), localGroup(), first()]',
        ].join('\n'),
        'src/shadowed-group.ts': [
          "import {useQueries as useGroup} from '@tanstack/react-query'",
          "import * as Query from '@tanstack/react-query'",
          'export function local(useGroup: () => unknown, Query: {useQueries: () => unknown}) {',
          '  const read = useGroup',
          '  const {useQueries: localGroup} = Query',
          '  return [read(), localGroup(), useGroup(), Query.useQueries()]',
          '}',
          '',
        ].join('\n'),
        'src/suspending.ts': [
          "import * as Query from '@tanstack/react-query'",
          'export const me = useSuspenseQuery(options)',
          'export const pages = useSuspenseInfiniteQuery(options)',
          'export const results = Query.useSuspenseQueries({queries: [tasks, comments]})',
        ].join('\n'),
        'src/disabled.ts':
          '// oxlint-disable-next-line operator/suspending-query -- the chrome renders a fallback identity\nexport const me = useQuery(options)\n',
        'src/disabled-group.ts':
          "import {useQueries} from '@tanstack/react-query'\n// oxlint-disable-next-line operator/suspending-query -- show each result while the others are still loading\nexport const results = useQueries({queries: [tasks, comments]})\n",
        'src/deprecated.ts': [
          'export async function loader() {',
          '  await queryClient.ensureQueryData(a)',
          '  await context.queryClient.ensureInfiniteQueryData(b)',
          '  void queryClient.prefetchQuery(c)',
          '  void queryClient.prefetchInfiniteQuery(d)',
          '}',
          '',
        ].join('\n'),
        'src/current.ts':
          "export async function loader() {\n  await queryClient.query({...a, staleTime: 'static'})\n  void queryClient.infiniteQuery(b)\n  prefetchQuery()\n  return queryClient.toString()\n}\n",
      },
    })
    diagnostics = await lint(project)
  })

  test.each(['src/inline-arrow.ts', 'src/inline-function.ts'])(
    '%s gives select an inline function and fails',
    file => {
      expect(codesFor(diagnostics, file, SELECT)).toEqual([SELECT])
    }
  )

  test('a named selector and a select object pass', () => {
    expect(codesFor(diagnostics, 'src/named.ts', SELECT)).toEqual([])
    expect(codesFor(diagnostics, 'src/prisma-shape.ts', SELECT)).toEqual([])
  })

  test.each(['src/use-query.tsx', 'src/use-infinite.ts'])(
    '%s reads without suspending and fails',
    file => {
      expect(codesFor(diagnostics, file, SUSPEND)).toEqual([SUSPEND])
    }
  )

  test('a suspending read passes, and so does a disable with its reason', () => {
    expect(codesFor(diagnostics, 'src/suspending.ts', SUSPEND)).toEqual([])
    expect(codesFor(diagnostics, 'src/disabled.ts', SUSPEND)).toEqual([])
    expect(codesFor(diagnostics, 'src/disabled-group.ts', SUSPEND)).toEqual([])
  })

  test('a grouped read gets guidance on shared suspense and call-site exceptions', async () => {
    const messages = messagesFor(diagnostics, 'src/use-queries.ts', SUSPEND)
    expect(messages).toHaveLength(1)
    const [message] = messages
    expect(message).toContain('`useSuspenseQueries`')
    expect(message).toContain('share a Suspense boundary')
    expect(message).toContain(
      'independent loading, partial results, or local recovery'
    )
    expect(message).toContain(
      '// oxlint-disable-next-line operator/suspending-query -- <reason>'
    )
    expect(await guidanceTopic(message)).toBe('react-best-practices/loading.md')
  })

  test('an aliased TanStack grouped read gets the same guidance', () => {
    expect(codesFor(diagnostics, 'src/aliased-group.ts', SUSPEND)).toEqual([
      SUSPEND,
    ])
  })

  test('a grouped read on the TanStack namespace gets the same guidance', () => {
    expect(codesFor(diagnostics, 'src/namespaced-group.ts', SUSPEND)).toEqual([
      SUSPEND,
    ])
  })

  test('a grouped read through a chain of const aliases gets flagged', () => {
    expect(codesFor(diagnostics, 'src/const-group.ts', SUSPEND)).toEqual([
      SUSPEND,
    ])
  })

  test('only the non-suspending alias destructured from the namespace gets flagged', () => {
    const file = 'src/destructured-group.ts'
    const grouped = diagnostics.filter(
      entry => entry.filename === file && entry.code === SUSPEND
    )
    expect(grouped.map(entry => entry.labels[0]?.span.line)).toEqual([4])
  })

  test('static template keys identify a grouped member and destructured alias', () => {
    const grouped = diagnostics.filter(
      entry =>
        entry.filename === 'src/computed-group.ts' && entry.code === SUSPEND
    )
    expect(grouped.map(entry => entry.labels[0]?.span.line)).toEqual([3, 4])
  })

  test('only the member key bound to a constant string identifies a grouped read', () => {
    const grouped = diagnostics.filter(
      entry =>
        entry.filename === 'src/const-key-group.ts' && entry.code === SUSPEND
    )
    expect(grouped.map(entry => entry.labels[0]?.span.line)).toEqual([3])
  })

  test('direct CommonJS requires and their const aliases get grouped guidance', () => {
    expect(codesFor(diagnostics, 'src/commonjs-group.cjs', SUSPEND)).toEqual([
      SUSPEND,
      SUSPEND,
      SUSPEND,
    ])
  })

  test.each(['src/late-required-group.cjs', 'src/late-imported-group.ts'])(
    '%s recognizes a later TanStack origin with an escaped package specifier',
    file => {
      expect(codesFor(diagnostics, file, SUSPEND)).toEqual([SUSPEND])
    }
  )

  test('a default parameter resolves the import despite a shadowing body binding', () => {
    const grouped = diagnostics.filter(
      entry =>
        entry.filename === 'src/default-parameter-group.ts' &&
        entry.code === SUSPEND
    )
    expect(grouped.map(entry => entry.labels[0]?.span.line)).toEqual([2])
  })

  test.each([
    'src/local-group.ts',
    'src/local-namespace-group.ts',
    'src/unrelated-alias-group.ts',
    'src/shadowed-group.ts',
    'src/other-commonjs-group.cjs',
  ])('%s has no TanStack grouped read', file => {
    expect(codesFor(diagnostics, file, SUSPEND)).toEqual([])
  })

  test('the grouped rule does not follow re-exports through local barrels', () => {
    expect(codesFor(diagnostics, 'src/barrel-group.ts', SUSPEND)).toEqual([])
  })

  test('each deprecated QueryClient method fails, naming its replacement', () => {
    expect(codesFor(diagnostics, 'src/deprecated.ts', METHODS)).toHaveLength(4)
    const messages = messagesFor(diagnostics, 'src/deprecated.ts', METHODS)
    expect(messages.join('\n')).toContain(
      "`queryClient.query({...options, staleTime: 'static'})`"
    )
    expect(messages.join('\n')).toContain(
      '`queryClient.infiniteQuery(options)`'
    )
    expect(messages.join('\n')).toContain(
      'Preserve whether the caller waits, and handle rejection if the old method swallowed errors.'
    )
  })

  test('the current methods, a bare function of the same name and an Object method pass', () => {
    expect(codesFor(diagnostics, 'src/current.ts', METHODS)).toEqual([])
  })

  test('each message ends with its pointer', () => {
    expect(
      messagesFor(diagnostics, 'src/inline-arrow.ts', SELECT).at(0)
    ).toEndWith('See the `deep-modules` skill, topic `sub-modules.md`.')
    expect(
      messagesFor(diagnostics, 'src/use-query.tsx', SUSPEND).at(0)
    ).toEndWith('See the `react-best-practices` skill, topic `loading.md`.')
    expect(
      messagesFor(diagnostics, 'src/deprecated.ts', METHODS).at(0)
    ).toEndWith(
      'Otherwise, turn off `operator/query-client-methods` until the project upgrades Query.'
    )
  })
})
