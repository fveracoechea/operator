import {describe, expect, test} from 'bun:test'
import {Option, Schema} from 'effect'

import {LedgerRepos, repoNames} from './repos.ts'

const decode = Schema.decodeUnknownOption(LedgerRepos)

describe('read the ledger repositories', () => {
  test('a comma, a space or a newline separates two repositories', () => {
    for (const text of [
      'terzo-ai/cerebro,terzo-ai/atlas',
      'terzo-ai/cerebro terzo-ai/atlas',
      'terzo-ai/cerebro\nterzo-ai/atlas',
      ' terzo-ai/cerebro , terzo-ai/atlas\n',
    ])
      expect(decode(text)).toEqual(
        Option.some(['terzo-ai/cerebro', 'terzo-ai/atlas'])
      )
  })

  test('an empty list, or an entry with no owner, is refused', () => {
    expect(decode('')).toEqual(Option.none())
    expect(decode('terzo-ai/cerebro, atlas')).toEqual(Option.none())
  })

  test('the token step gets the names without their owner', () => {
    expect(repoNames(['terzo-ai/cerebro', 'terzo-ai/atlas'])).toBe(
      'cerebro,atlas'
    )
  })
})
