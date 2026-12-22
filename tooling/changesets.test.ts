import {describe, expect, test} from 'bun:test'

import {changelogSection, isChangesetFile} from './changesets.ts'

describe('isChangesetFile', () => {
  test('a generated changeset name is one', () => {
    expect(isChangesetFile('lucky-pandas-dance.md')).toBe(true)
  })

  test('the README is not', () => {
    expect(isChangesetFile('README.md')).toBe(false)
  })

  test('the config is not', () => {
    expect(isChangesetFile('config.json')).toBe(false)
  })
})

describe('changelogSection', () => {
  const changelog = [
    '# @fveracoechea/operator',
    '',
    '## 0.2.0',
    '',
    '### Minor Changes',
    '',
    '- A second command.',
    '',
    '## 0.1.0',
    '',
    '### Patch Changes',
    '',
    '- The first release.',
    '',
  ].join('\n')

  test('reads the newest entry and stops at the next heading', () => {
    expect(changelogSection(changelog, '0.2.0')).toBe(
      '### Minor Changes\n\n- A second command.'
    )
  })

  test('reads the last entry, which has no heading after it', () => {
    expect(changelogSection(changelog, '0.1.0')).toBe(
      '### Patch Changes\n\n- The first release.'
    )
  })

  test('a version with no entry gives an empty string', () => {
    expect(changelogSection(changelog, '9.9.9')).toBe('')
  })
})
