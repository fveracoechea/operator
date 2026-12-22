import {describe, expect, test} from 'bun:test'
import {Result} from 'effect'

import {EditedPaths} from './main.ts'

const PATCH_TEXT = [
  '*** Begin Patch',
  '*** Add File: src/new.ts',
  '+export const a = 1',
  '*** Update File: /project/src/old.ts',
  '@@',
  '-a',
  '+b',
  '*** End Patch',
].join('\n')

function patched(output: unknown) {
  return EditedPaths.opencode({
    tool: 'patch',
    input: {patchText: PATCH_TEXT},
    output,
  })
}

describe('EditedPaths.opencode, for a patch that reports no applied hunk', () => {
  test('an empty list of applied hunks falls back to the patch text', () => {
    expect(patched({applied: []})).toEqual(
      Result.succeed(['src/new.ts', '/project/src/old.ts'])
    )
  })

  test('a list of applied hunks that holds one still wins over the text', () => {
    expect(
      patched({applied: [{type: 'update', target: '/project/src/only.ts'}]})
    ).toEqual(Result.succeed(['/project/src/only.ts']))
  })

  test('applied hunks that are all deletes leave no path, and the text is not read', () => {
    expect(
      patched({applied: [{type: 'delete', target: '/project/src/old.ts'}]})
    ).toEqual(Result.succeed([]))
  })
})

describe('the form of an edited path', () => {
  test('a path comes back as the tool wrote it, relative or absolute', () => {
    expect(
      EditedPaths.claudeCode({
        tool_name: 'Write',
        tool_input: {file_path: 'src/a.ts'},
      })
    ).toEqual(['src/a.ts'])
    expect(
      EditedPaths.claudeCode({
        tool_name: 'Write',
        tool_input: {file_path: '/elsewhere/a.ts'},
      })
    ).toEqual(['/elsewhere/a.ts'])
    expect(
      EditedPaths.opencode({
        tool: 'write',
        input: {path: '../a.ts'},
        output: {},
      })
    ).toEqual(Result.succeed(['../a.ts']))
    expect(patched({})).toEqual(
      Result.succeed(['src/new.ts', '/project/src/old.ts'])
    )
  })
})
