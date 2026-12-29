import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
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
          'export const results = useQueries({queries: [tasks, comments]})\n',
        'src/suspending.ts':
          'export const me = useSuspenseQuery(options)\nexport const pages = useSuspenseInfiniteQuery(options)\nexport const results = useSuspenseQueries({queries: [tasks, comments]})\n',
        'src/disabled.ts':
          '// oxlint-disable-next-line operator/suspending-query -- the chrome renders a fallback identity\nexport const me = useQuery(options)\n',
        'src/disabled-group.ts':
          '// oxlint-disable-next-line operator/suspending-query -- show each result while the others are still loading\nexport const results = useQueries({queries: [tasks, comments]})\n',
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

  test('a grouped read gets guidance on shared suspense and call-site exceptions', () => {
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
    expect(message).toEndWith(
      'See the `react-best-practices` skill, topic `loading.md`.'
    )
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
