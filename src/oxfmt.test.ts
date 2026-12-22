import {describe, expect, test} from 'bun:test'

import {defaultIgnorePatterns, oxfmtConfig} from './oxfmt.ts'

describe('the exported oxfmt config', () => {
  test('ignores the directories the skills sync writes', () => {
    expect(oxfmtConfig.ignorePatterns).toEqual(defaultIgnorePatterns)
    expect(defaultIgnorePatterns).toContain('.agents')
    expect(defaultIgnorePatterns).toContain('.claude')
  })
})
