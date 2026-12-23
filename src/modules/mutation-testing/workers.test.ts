import {describe, expect, test} from 'bun:test'

import {Workers} from './workers.ts'

describe('Workers.count', () => {
  test('a project that sets no cores gets four workers', () => {
    expect(Workers.count({cores: undefined, available: 16})).toBe(4)
  })

  test('a project raises the workers above four with cores', () => {
    expect(Workers.count({cores: 8, available: 16})).toBe(8)
  })

  test('a run never starts more workers than the machine has', () => {
    expect(Workers.count({cores: 8, available: 2})).toBe(2)
    expect(Workers.count({cores: undefined, available: 2})).toBe(2)
  })
})
