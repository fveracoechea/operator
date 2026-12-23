import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const RULE = 'operator(no-time-zone)'

describe('operator/no-time-zone', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig({
        rules: {
          'operator/no-time-zone': [
            'error',
            {allowFiles: ['src/lib/format/recorded-day.ts']},
          ],
        },
      }),
      files: {
        'src/intl.ts':
          "export const DAY = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeZone: 'UTC'})\n",
        'src/bound.ts':
          "const OPTIONS = {day: 'numeric', timeZone: 'America/New_York'} as const\nexport const DAY = new Intl.DateTimeFormat('en-US', OPTIONS)\n",
        'src/locale.ts':
          "export function day(at: Date, zone: string) {\n  return at.toLocaleDateString('en-US', {timeZone: zone})\n}\n",
        'src/viewer.ts':
          "export const DAY = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium'})\n",
        'src/payload.ts':
          "export const body = send({data: {markdown: '# Brief', timeZone: 'UTC'}})\n",
        'src/lib/format/recorded-day.ts':
          "export const DAY = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC'})\n",
      },
    })
    diagnostics = await lint(project)
  })

  test.each(['src/intl.ts', 'src/bound.ts', 'src/locale.ts'])(
    '%s pins a zone on a formatter and fails',
    file => {
      expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
    }
  )

  test('a formatter on the viewer zone passes, and so does a zone in data', () => {
    expect(codesFor(diagnostics, 'src/viewer.ts', RULE)).toEqual([])
    expect(codesFor(diagnostics, 'src/payload.ts', RULE)).toEqual([])
  })

  test('a file the project lists may pin one', () => {
    expect(
      codesFor(diagnostics, 'src/lib/format/recorded-day.ts', RULE)
    ).toEqual([])
  })

  test('the message ends with its pointer', () => {
    expect(messagesFor(diagnostics, 'src/intl.ts', RULE).at(0)).toEndWith(
      'See the `tanstack-tools` skill, topic `start-routes-and-ssr.md`.'
    )
  })
})
