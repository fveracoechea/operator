import {describe, expect, test} from 'bun:test'
import {Option, Schema} from 'effect'

import {Findings, ReviewerId} from './main.ts'

/** Each Reviewer's own category and one that belongs to another Reviewer. */
const SCOPES = {
  'review-correctness': {own: 'exposed-secret', other: 'misplaced-code'},
  'review-frontend-quality': {own: 'design-system-gap', other: 'logic-bug'},
  'review-architecture': {own: 'thrown-error', other: 're-render'},
  'review-performance': {own: 'waterfall', other: 'aria-misuse'},
  'review-accessibility': {own: 'contrast', other: 'waterfall'},
} as const

function finding(category: string) {
  return {
    file: 'src/cart.ts',
    line: 4,
    tier: 'blocker',
    category,
    title: 'The total skips the discount',
    problem: 'The total ignores the discount the cart applied.',
  }
}

describe('the Reviewer roster', () => {
  test("keeps today's five Reviewer ids", () => {
    expect(ReviewerId.literals).toEqual([
      'review-correctness',
      'review-frontend-quality',
      'review-architecture',
      'review-performance',
      'review-accessibility',
    ])
  })

  test.each(ReviewerId.literals)(
    '%s decodes a finding in its own category',
    reviewer => {
      const decoded = Schema.decodeUnknownOption(Findings[reviewer])(
        finding(SCOPES[reviewer].own)
      )

      expect(Option.map(decoded, f => f.category)).toEqual(
        Option.some(SCOPES[reviewer].own)
      )
    }
  )

  test.each(ReviewerId.literals)(
    '%s fails a finding in a category of another Reviewer',
    reviewer => {
      expect(
        Schema.decodeUnknownOption(Findings[reviewer])(
          finding(SCOPES[reviewer].other)
        )
      ).toEqual(Option.none())
    }
  )
})

describe('a finding', () => {
  const decode = Schema.decodeUnknownOption(Findings['review-correctness'])

  test('trims its title and problem', () => {
    const decoded = decode({
      ...finding('logic-bug'),
      title: '  Total skips the discount ',
      problem: ' It ignores the discount. ',
    })

    expect(Option.map(decoded, f => [f.title, f.problem])).toEqual(
      Option.some(['Total skips the discount', 'It ignores the discount.'])
    )
  })

  test('fails with a blank title', () => {
    expect(decode({...finding('logic-bug'), title: '   '})).toEqual(
      Option.none()
    )
  })

  test('fails on a line that is not positive', () => {
    expect(decode({...finding('logic-bug'), line: 0})).toEqual(Option.none())
  })

  test('carries its fix, visual, references, source and escalation', () => {
    const full = {
      file: 'src/cart.ts',
      line: 4,
      tier: 'blocker',
      category: 'logic-bug',
      title: 'The total skips the discount',
      problem: 'The total ignores the discount the cart applied.',
      endLine: 6,
      fix: {kind: 'example', language: 'ts', code: 'total - discount'},
      visual: {kind: 'diff', body: '- total\n+ total - discount'},
      reasoning: 'The discount is applied before the total.',
      references: [{file: 'src/discount.ts', line: 2}],
      impact: 'breaking',
      source: {kind: 'opinion', file: 'skills/x.md', heading: 'Y'},
      escalation: 'opinion',
    } as const

    expect(decode(full)).toEqual(Option.some(full))
  })

  test('fails on a fix of a kind it does not know', () => {
    expect(
      decode({
        ...finding('logic-bug'),
        fix: {kind: 'replacement', code: 'x'},
      })
    ).toEqual(Option.none())
  })
})
