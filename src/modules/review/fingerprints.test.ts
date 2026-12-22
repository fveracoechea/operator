import {describe, expect, test} from 'bun:test'

import {EffectTest} from '../../lib/effect-test.ts'
import {FindingId, Review} from './main.ts'

const code = ['if (total > 0) {', 'return total']

function keep(kept: readonly FindingId[]) {
  return kept.length
}

describe('fingerprints', () => {
  test("match today's poster, so threads and the Review Ledger join across the cutover", async () => {
    const fingerprinted = await EffectTest.run({
      effect: Review.withFingerprints([
        {file: 'src/cart.ts', line: 20, category: 'edge-case', anchor: code},
        {
          file: 'src/cart.ts',
          line: 9,
          category: 'logic-bug',
          anchor: ['  if (total > 0)  {', '', '\treturn   total'],
        },
        {file: 'src/cart.ts', line: 3, category: 'logic-bug', anchor: code},
      ]),
    })

    expect(fingerprinted.map(f => `${f.line} ${f.fingerprint}`)).toEqual([
      '3 b00e7e8ebd03',
      '9 7e116defe5cb',
      '20 8d9124fdb257',
    ])
  })

  test('keep the finding itself', async () => {
    const [fingerprinted] = await EffectTest.run({
      effect: Review.withFingerprints([
        {file: 'src/a.ts', line: 1, category: 'logic-bug', anchor: code},
      ]),
    })

    expect(fingerprinted).toMatchObject({file: 'src/a.ts', line: 1})
  })

  test('ignore the line, so a push that moves the code keeps the thread', async () => {
    const [first, moved] = await EffectTest.run({
      effect: Review.withFingerprints([
        {file: 'src/a.ts', line: 1, category: 'logic-bug', anchor: code},
        {file: 'src/b.ts', line: 1, category: 'logic-bug', anchor: code},
      ]),
    })
    const [shifted] = await EffectTest.run({
      effect: Review.withFingerprints([
        {file: 'src/a.ts', line: 40, category: 'logic-bug', anchor: code},
      ]),
    })

    expect(shifted?.fingerprint).toBe(first?.fingerprint)
    expect(moved?.fingerprint).not.toBe(first?.fingerprint)
  })
})

describe('a finding ID', () => {
  test('is a branded string a plain string cannot stand in for', () => {
    const id = FindingId.make('b00e7e8ebd03')

    // @ts-expect-error a plain string is not a FindingId
    expect(keep(['b00e7e8ebd03'])).toBe(1)
    expect(keep([id])).toBe(1)
  })

  test('is 12 hex digits', () => {
    expect(() => FindingId.make('B00E7E8EBD03')).toThrow()
    expect(() => FindingId.make('b00e7e8ebd0')).toThrow()
  })
})
