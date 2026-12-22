import {expect, test} from 'bun:test'
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {unpack} from './consumer.ts'

test('unpack removes the folder pack made', () => {
  const into = mkdtempSync(join(tmpdir(), 'operator-oc-pack-'))
  writeFileSync(join(into, 'plugin.tgz'), '')

  unpack(join(into, 'plugin.tgz'))

  expect(existsSync(into)).toBe(false)
})

test('unpack leaves a folder pack did not make', () => {
  const other = mkdtempSync(join(tmpdir(), 'operator-not-a-pack-'))
  writeFileSync(join(other, 'kept.txt'), '')
  try {
    unpack(join(other, 'plugin.tgz'))

    expect(existsSync(join(other, 'kept.txt'))).toBe(true)
  } finally {
    rmSync(other, {recursive: true, force: true})
  }
})
