import type {Finding} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Runtime} from 'effect'
import {CliError} from 'effect/cli'

import {Check, FindingsFound} from './main.ts'

const CSS: Finding = {
  file: 'src/styles.css',
  line: 4,
  rule: 'stylesheet-class-reason',
  message: 'Fix it.',
}

const KNIP: Finding = {
  file: 'knip.json',
  rule: 'tool-excludes-claude',
  message: 'Add it.',
}

describe('Check.lines', () => {
  test('is one ASCII line per finding, naming the file, line and rule', () => {
    expect(Check.lines([CSS, KNIP])).toBe(
      'src/styles.css:4: stylesheet-class-reason: Fix it.\nknip.json: tool-excludes-claude: Add it.\n'
    )
  })

  test('is empty for no findings', () => {
    expect(Check.lines([])).toBe('')
  })
})

describe('Check.report', () => {
  test('says there are no findings in one line', () => {
    expect(Check.report({check: 'structure', findings: []})).toBe(
      'structure: no findings.\n'
    )
  })

  test('ends the lines with a blank line and the count', () => {
    expect(Check.report({check: 'structure', findings: [CSS, KNIP]})).toBe(
      'src/styles.css:4: stylesheet-class-reason: Fix it.\nknip.json: tool-excludes-claude: Add it.\n\nstructure: 2 findings.\n'
    )
  })

  test('counts one finding in the singular', () => {
    expect(Check.report({check: 'code-style', findings: [KNIP]})).toBe(
      'knip.json: tool-excludes-claude: Add it.\n\ncode-style: 1 finding.\n'
    )
  })
})

describe('Check.sorted', () => {
  test('orders by file as a person reads it, then a finding with no line, then by line', () => {
    const findings: Finding[] = [
      {file: 'src/b/B.test.ts', rule: 'r', message: 'm'},
      {file: 'a.md', line: 10, rule: 'r', message: 'm'},
      {file: 'a.md', line: 3, rule: 'second', message: 'm'},
      {file: 'src/b/a.test.ts', rule: 'r', message: 'm'},
      {file: 'a.md', rule: 'r', message: 'm'},
      {file: 'a.md', line: 3, rule: 'first', message: 'm'},
    ]
    expect(
      Check.sorted(findings).map(
        ({file, line, rule}) => `${file}:${line ?? '-'}:${rule}`
      )
    ).toEqual([
      'a.md:-:r',
      'a.md:3:second',
      'a.md:3:first',
      'a.md:10:r',
      'src/b/a.test.ts:-:r',
      'src/b/B.test.ts:-:r',
    ])
  })

  test('leaves its input in place', () => {
    const findings = [CSS, KNIP]
    Check.sorted(findings)
    expect(findings).toEqual([CSS, KNIP])
  })
})

describe('FindingsFound', () => {
  test('exits 2 and names the count', () => {
    const found = new FindingsFound({check: 'structure', count: 3})
    expect(Runtime.getErrorExitCode(found)).toBe(2)
    expect(found.message).toBe('structure: 3 findings.')
  })

  test('is not logged again, since the report already went to stdout', () => {
    const found = new FindingsFound({check: 'structure', count: 3})
    expect(Runtime.getErrorReported(found)).toBe(false)
    expect(CliError.getUserMessage(found)).toBeUndefined()
  })
})
