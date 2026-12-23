import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const SELECTORS = 'operator(synchronous-selectors)'

const GOOD = `interface Movie {
  status: string
  budget: number
}

export function isReleased(movie: Movie) {
  return movie.status === 'released'
}

export function budgetIsBiggerThan(minimum: number) {
  return function hasBudget(movie: Movie) {
    return movie.budget > minimum
  }
}

export const byStatus = (status: string) => (movie: Movie) => movie.status === status

function title(movie: Movie) {
  return movie.status
}

export {title}

export const STATUSES = ['released', 'draft']
`

const CYCLE = `export function even(count: number): unknown {
  return count === 0 || odd
}

export function odd(count: number): unknown {
  return even
}
`

/** Selector files that fail, each the `selectors.ts` of its own module. */
const FAILS = {
  async:
    'export async function isReleased(movie: {id: string}) {\n  return movie.id\n}\n',
  promise:
    'export function isReleased(movie: {id: string}): Promise<string> {\n  return Promise.resolve(movie.id)\n}\n',
  'returned-async':
    'export function above(minimum: number) {\n  return async (budget: number) => budget > minimum\n}\n',
  'returned-promise':
    'export function above(minimum: number) {\n  return function check(budget: number): Promise<boolean> {\n    return Promise.resolve(budget > minimum)\n  }\n}\n',
  'awaits-inside':
    'export const load = async (id: string) => {\n  await Promise.resolve(id)\n  return id\n}\n',
  'no-parameter':
    'export function isReleased() {\n  return function check(movie: {status: string}) {\n    return movie.status === "released"\n  }\n}\n',
  'no-parameter-arrow':
    'export const isReleased = () => (movie: {status: string}) => movie.status === "released"\n',
  'exported-later':
    'async function isReleased(movie: {id: string}) {\n  return movie.id\n}\nexport {isReleased}\n',
}

describe('operator/synchronous-selectors', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/modules/movie/selectors.ts': GOOD,
        'src/modules/tv/selectors/main.ts': GOOD,
        'src/modules/tv/selectors/by-date.ts':
          'export async function byDate(date: string) {\n  return date\n}\n',
        'src/modules/movie/play.ts':
          'export async function play(id: string) {\n  return id\n}\n',
        'src/modules/movie/selectors.test.ts':
          'export async function load(id: string) {\n  return id\n}\n',
        'src/modules/cycle/selectors.ts': CYCLE,
        'src/lib/selectors.ts':
          'export async function load(id: string) {\n  return id\n}\n',
        ...Object.fromEntries(
          Object.entries(FAILS).map(([name, text]) => [
            `src/modules/${name}/selectors.ts`,
            text,
          ])
        ),
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    'src/modules/movie/selectors.ts',
    'src/modules/tv/selectors/main.ts',
    'src/modules/movie/play.ts',
    'src/modules/movie/selectors.test.ts',
    'src/lib/selectors.ts',
  ])('%s passes', file => {
    expect(codesFor(diagnostics, file, SELECTORS)).toEqual([])
  })

  test('two selectors that return each other pass', () => {
    expect(
      codesFor(diagnostics, 'src/modules/cycle/selectors.ts', SELECTORS)
    ).toEqual([])
  })

  test('a file in a selectors folder is a selector', () => {
    expect(
      codesFor(diagnostics, 'src/modules/tv/selectors/by-date.ts', SELECTORS)
    ).toEqual([SELECTORS])
  })

  test.each(Object.keys(FAILS))('the %s selector fails', name => {
    expect(
      codesFor(diagnostics, `src/modules/${name}/selectors.ts`, SELECTORS)
    ).toEqual([SELECTORS])
  })

  test('each message ends with the topic that explains the fix', async () => {
    for (const name of ['async', 'no-parameter'])
      expect(
        messagesFor(
          diagnostics,
          `src/modules/${name}/selectors.ts`,
          SELECTORS
        ).at(0)
      ).toEndWith('See the `deep-modules` skill, topic `sub-modules.md`.')
    expect(
      await Bun.file('skills/tooling/deep-modules/sub-modules.md').text()
    ).toContain('`operator/synchronous-selectors`')
  })
})
