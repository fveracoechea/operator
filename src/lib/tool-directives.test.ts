import {describe, expect, test} from 'bun:test'

import {PackageRoot} from './package-root.ts'
import {ToolDirectives} from './tool-directives.ts'

const SKILL = await Bun.file(
  `${PackageRoot.path}/skills/tooling/no-comments/SKILL.md`
).text()

/** The code spans in the list items of one section of the skill. */
function spansOf(heading: string) {
  const body = SKILL.split(/^## /mu).find(part =>
    part.startsWith(`${heading}\n`)
  )
  const items = (body ?? '').split('\n').filter(line => line.startsWith('- '))
  return items.flatMap(item =>
    [...item.matchAll(/`([^`]+)`/gu)].map(([, span = '']) => span)
  )
}

/**
 * A rule id or the reason marker, which a Directives item names beside its
 * directives.
 */
function isAside(span: string) {
  return span.startsWith('operator') || span === '--'
}

describe('ToolDirectives', () => {
  test('the no-comments skill names every directive in the list, as a directive or an allowed tag', () => {
    const named = [
      ...spansOf('Directives'),
      ...spansOf('Use only the allowed tags'),
    ]
    expect(named.length).toBeGreaterThan(0)
    expect(
      ToolDirectives.tokens.filter(
        token => !named.some(span => span.startsWith(token))
      )
    ).toEqual([])
  })

  test('the list holds every directive the Directives section of the skill names', () => {
    const named = spansOf('Directives').filter(span => !isAside(span))
    expect(named.length).toBeGreaterThan(0)
    expect(
      named.filter(
        span => !ToolDirectives.tokens.some(token => span.startsWith(token))
      )
    ).toEqual([])
  })

  test('a comment that holds a directive anywhere stays, for the reason its kind gives', () => {
    expect(
      [
        ' oxlint-disable-next-line no-console -- the CLI prints',
        'see the note. @ts-expect-error the test passes a string',
        '! (c) Terzo',
        '/*! (c) Terzo */',
        '* @internal',
        ' webpackPrefetch: true ',
        ' the retry limit',
      ].map(text => ToolDirectives.kindIn(text))
    ).toEqual([
      'suppression',
      'suppression',
      undefined,
      'legal',
      'knip-tag',
      'directive',
      undefined,
    ])
  })

  test('a comment leads with a directive at its start, or at the start of a line for a tag a block carries', () => {
    expect(
      [
        ' @ts-expect-error the test passes a string',
        '#__PURE__',
        ' @__NO_SIDE_EFFECTS__ ',
        ' webpackChunkName: "editor" ',
        ' Stryker disable next-line all: a log line',
        ' c8 ignore next',
        '*\n * The entry.\n * @license MIT\n ',
        '* @vitest-environment jsdom ',
      ].map(value => [value, ToolDirectives.leads(value)])
    ).toEqual(
      [
        ' @ts-expect-error the test passes a string',
        '#__PURE__',
        ' @__NO_SIDE_EFFECTS__ ',
        ' webpackChunkName: "editor" ',
        ' Stryker disable next-line all: a log line',
        ' c8 ignore next',
        '*\n * The entry.\n * @license MIT\n ',
        '* @vitest-environment jsdom ',
      ].map(value => [value, true])
    )
  })

  test('a comment does not lead with a directive it only mentions, or with one another check owns', () => {
    expect(
      [
        ' why we avoid @ts-ignore here',
        ' the retry limit\n @ts-nocheck',
        ' @ts-ignored',
        ' webpack builds this chunk',
        ' webpackFoo: true ',
        ' oxlint-disable-next-line no-console -- the CLI prints',
        '* @deprecated Use `load`. ',
        '* @internal ',
      ].map(value => [value, ToolDirectives.leads(value)])
    ).toEqual(
      [
        ' why we avoid @ts-ignore here',
        ' the retry limit\n @ts-nocheck',
        ' @ts-ignored',
        ' webpack builds this chunk',
        ' webpackFoo: true ',
        ' oxlint-disable-next-line no-console -- the CLI prints',
        '* @deprecated Use `load`. ',
        '* @internal ',
      ].map(value => [value, false])
    )
  })
})
