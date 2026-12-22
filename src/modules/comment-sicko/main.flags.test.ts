import {describe, expect, test} from 'bun:test'

import {CommentSicko} from './main.ts'

describe('CommentSicko.flagsMarkdown', () => {
  test('lists each Reshape Flag with its kind, reason and the comment fenced whole', () => {
    const markdown = CommentSicko.flagsMarkdown([
      {
        path: 'src/a.ts',
        symbol: 'retry',
        comment: '// wait ``` then retry',
        kind: 'rename',
        reason: 'The name should say it waits.',
      },
    ])
    expect(markdown).toBe(
      [
        '# Reshape Flags',
        '',
        'Reshape each symbol so the code says what the comment or suppression below said.',
        '',
        '## `retry` in `src/a.ts`',
        '',
        '- Kind: rename',
        '- Reason: The name should say it waits.',
        '',
        '````',
        '// wait ``` then retry',
        '````',
        '',
      ].join('\n')
    )
  })

  test('says so when there is no flag', () => {
    expect(CommentSicko.flagsMarkdown([])).toBe(
      '# Reshape Flags\n\nComment Sicko flagged no symbol.\n'
    )
  })
})
