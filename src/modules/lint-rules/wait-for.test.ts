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

const RULE = 'operator(no-dom-expect-in-wait-for)'

/** A test body, one per fixture file. */
function suite(body: string) {
  return `test('t', async () => {\n${body}\n})\n`
}

describe('operator/no-dom-expect-in-wait-for', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/bound-node.test.tsx': suite(
          "  const saving = screen.queryByText('Saving')\n  await waitFor(() => expect(saving).toBeNull())"
        ),
        'src/query-call.test.tsx': suite(
          "  await waitFor(() => {\n    expect(screen.queryByRole('dialog')).not.toBeNull()\n  })"
        ),
        'src/dom-matcher.test.tsx': suite(
          '  await waitFor(() => expect(row).toBeInTheDocument())'
        ),
        'src/negated-matcher.test.tsx': suite(
          '  await waitFor(function poll() {\n    expect(row).not.toHaveTextContent("x")\n  })'
        ),
        'src/boolean.test.tsx': suite(
          "  await waitFor(() => expect(screen.queryByText('Saving') === null).toBe(true))"
        ),
        'src/value.test.tsx': suite(
          '  await waitFor(() => expect(result.current.count).toBe(2))'
        ),
        'src/outside.test.tsx': suite(
          "  const row = screen.getByText('x')\n  expect(row).toBeInTheDocument()"
        ),
        'src/removed.test.tsx': suite(
          "  await waitForElementToBeRemoved(() => screen.queryByText('Saving'))"
        ),
      },
    })
    diagnostics = await lint(project)
  })

  test.each([
    ['a bound query result', 'src/bound-node.test.tsx'],
    ['a query call', 'src/query-call.test.tsx'],
    ['a jest-dom matcher', 'src/dom-matcher.test.tsx'],
    ['a negated jest-dom matcher', 'src/negated-matcher.test.tsx'],
  ])('%s inside waitFor fails', (_case, file) => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([RULE])
  })

  test.each([
    ['a boolean', 'src/boolean.test.tsx'],
    ['a plain value', 'src/value.test.tsx'],
    ['a node outside waitFor', 'src/outside.test.tsx'],
    ['waitForElementToBeRemoved', 'src/removed.test.tsx'],
  ])('%s passes', (_case, file) => {
    expect(codesFor(diagnostics, file, RULE)).toEqual([])
  })

  test('the message points to the installed test guidance', async () => {
    const [message] = messagesFor(diagnostics, 'src/bound-node.test.tsx', RULE)
    expect(await guidanceTopic(message)).toBe('deep-modules/module-tests.md')
  })
})
