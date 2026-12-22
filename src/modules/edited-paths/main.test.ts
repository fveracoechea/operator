import {describe, expect, test} from 'bun:test'
import {Result} from 'effect'

import {EditedPaths} from './main.ts'

function patch(...body: readonly string[]) {
  return ['*** Begin Patch', ...body, '*** End Patch'].join('\n')
}

function patched(patchText: string) {
  return EditedPaths.opencode({tool: 'patch', input: {patchText}, output: {}})
}

function survivors(patchText: string) {
  return Result.getOrThrow(patched(patchText))
}

function failure(patchText: string) {
  const edited = patched(patchText)
  if (Result.isSuccess(edited)) throw new Error('expected a malformed patch')
  return edited.failure
}

describe('EditedPaths.claudeCode', () => {
  test.each(['Write', 'Edit', 'MultiEdit'])(
    '%s left the file it names',
    tool => {
      expect(
        EditedPaths.claudeCode({
          tool_name: tool,
          tool_input: {file_path: '/p/a.ts'},
        })
      ).toEqual(['/p/a.ts'])
    }
  )

  test('NotebookEdit left the notebook it names', () => {
    expect(
      EditedPaths.claudeCode({
        tool_name: 'NotebookEdit',
        tool_input: {notebook_path: '/p/a.ipynb'},
      })
    ).toEqual(['/p/a.ipynb'])
  })

  test('a tool that edits nothing left no path', () => {
    expect(
      EditedPaths.claudeCode({
        tool_name: 'Read',
        tool_input: {file_path: '/p/a.ts'},
      })
    ).toEqual([])
  })

  test('an edit with no path left none', () => {
    expect(
      EditedPaths.claudeCode({tool_name: 'Write', tool_input: {}})
    ).toEqual([])
    expect(EditedPaths.claudeCode({tool_name: 'Write'})).toEqual([])
    expect(
      EditedPaths.claudeCode({tool_name: 'Write', tool_input: {file_path: ''}})
    ).toEqual([])
  })
})

describe('EditedPaths.opencode, for write and edit', () => {
  test.each(['write', 'edit'])('%s left the file it names', tool => {
    expect(
      EditedPaths.opencode({tool, input: {path: 'src/a.ts'}, output: {}})
    ).toEqual(Result.succeed(['src/a.ts']))
  })

  test('keys beside the path, such as the content OpenCode sends, are ignored', () => {
    expect(
      EditedPaths.opencode({
        tool: 'write',
        input: {path: 'src/a.ts', content: 'export {}'},
        output: {title: 'src/a.ts', metadata: {}},
      })
    ).toEqual(Result.succeed(['src/a.ts']))
  })

  test('a tool that edits nothing left no path', () => {
    expect(
      EditedPaths.opencode({tool: 'read', input: {path: 'a.ts'}, output: {}})
    ).toEqual(Result.succeed([]))
  })

  test('arguments of another shape are malformed, never an empty set of paths', () => {
    const edited = EditedPaths.opencode({
      tool: 'write',
      input: {filePath: 'a.ts'},
      output: {},
    })
    expect(Result.isFailure(edited)).toBe(true)
    if (Result.isFailure(edited)) {
      expect(edited.failure._tag).toBe('EditedPaths.MalformedEdit')
      expect(edited.failure.tool).toBe('write')
      expect(edited.failure.message).toStartWith(
        'write arguments are not the shape operator supports: '
      )
    }
  })

  test.each(['edit', 'patch'])(
    'malformed %s arguments name the tool too',
    tool => {
      const edited = EditedPaths.opencode({
        tool,
        input: {filePath: 'a.ts'},
        output: {},
      })
      expect(Result.isFailure(edited)).toBe(true)
      if (Result.isFailure(edited))
        expect(edited.failure.message).toStartWith(
          `${tool} arguments are not the shape operator supports: `
        )
    }
  )
})

describe('EditedPaths.opencode, for patch', () => {
  test('the hunks the patch reports it applied win over its text', () => {
    expect(
      EditedPaths.opencode({
        tool: 'patch',
        input: {patchText: patch('*** Add File: src/ignored.ts', '+x')},
        output: {
          applied: [
            {type: 'add', target: '/p/src/a.ts'},
            {type: 'delete', target: '/p/src/gone.ts'},
            {type: 'update', target: '/p/src/b.ts'},
          ],
        },
      })
    ).toEqual(Result.succeed(['/p/src/a.ts', '/p/src/b.ts']))
  })

  test('keys beside the patch text and the applied hunks are ignored', () => {
    const patchText = patch('*** Add File: src/a.ts', '+x')
    expect(
      EditedPaths.opencode({
        tool: 'patch',
        input: {patchText, workdir: '/p'},
        output: {title: 'patch', metadata: {}},
      })
    ).toEqual(Result.succeed(['src/a.ts']))
    expect(
      EditedPaths.opencode({
        tool: 'patch',
        input: {patchText, workdir: '/p'},
        output: {
          title: 'patch',
          applied: [{type: 'update', target: '/p/src/b.ts', additions: 1}],
        },
      })
    ).toEqual(Result.succeed(['/p/src/b.ts']))
  })

  test('an added file survives', () => {
    expect(
      survivors(patch('*** Add File: docs/adr/0099-example.md', '+# ADR-0099'))
    ).toEqual(['docs/adr/0099-example.md'])
  })

  test('a deleted file never survives', () => {
    expect(
      survivors(
        patch('*** Delete File: src/gone.ts', '*** Add File: src/new.ts', '+x')
      )
    ).toEqual(['src/new.ts'])
  })

  test('only the destination of a move survives', () => {
    expect(
      survivors(
        patch(
          '*** Update File: src/old.ts',
          '*** Move to: docs/adr/0100-new.md',
          '@@',
          '-const a = 1',
          '+const a = 2'
        )
      )
    ).toEqual(['docs/adr/0100-new.md'])
  })

  test('every file a patch updates or adds survives', () => {
    expect(
      survivors(
        patch(
          '*** Update File: src/example.ts',
          '@@',
          '-export const value = 1',
          '+export const value = 2',
          '*** Add File: docs/adr/0099-example.md',
          '+# ADR-0099: Example'
        )
      )
    ).toEqual(['src/example.ts', 'docs/adr/0099-example.md'])
  })

  test('a body line that looks like a header is body, not a header', () => {
    expect(
      survivors(
        patch(
          '*** Add File: src/doc.md',
          '+*** Add File: docs/adr/0101-sneaky.md',
          '+text'
        )
      )
    ).toEqual(['src/doc.md'])
  })

  test('an indented header ends the body and names a file', () => {
    expect(
      survivors(
        patch(
          '*** Add File: src/doc.md',
          '+text',
          '  *** Add File: docs/adr/0101-sneaky.md',
          '+text'
        )
      )
    ).toEqual(['src/doc.md', 'docs/adr/0101-sneaky.md'])
  })

  test.each(['Add', 'Delete'])(
    'an indented %s header inside an update body is a context line',
    kind => {
      expect(
        survivors(
          patch(
            '*** Update File: src/doc.md',
            '@@',
            ` *** ${kind} File: docs/adr/0101-sneaky.md`,
            '+text'
          )
        )
      ).toEqual(['src/doc.md'])
    }
  )

  test('an environment line after the begin marker is skipped', () => {
    expect(
      survivors(
        patch('*** Environment ID: env-1', '*** Add File: src/a.ts', '+x')
      )
    ).toEqual(['src/a.ts'])
  })

  test('an end-of-file marker stays inside its update', () => {
    expect(
      survivors(
        patch(
          '*** Update File: src/a.ts',
          '@@',
          '-a',
          '+b',
          '*** End of File',
          '*** Add File: src/b.ts',
          '+x'
        )
      )
    ).toEqual(['src/a.ts', 'src/b.ts'])
  })

  test('a move after an end-of-file marker is still a move', () => {
    expect(
      survivors(
        patch(
          '*** Update File: src/a.ts',
          '*** End of File',
          '*** Move to: docs/adr/0104.md',
          '@@',
          '-a',
          '+b'
        )
      )
    ).toEqual(['docs/adr/0104.md'])
  })

  test('a path with spaces keeps its spaces', () => {
    expect(
      survivors(patch('*** Add File: docs/adr/0102 my note.md', '+text'))
    ).toEqual(['docs/adr/0102 my note.md'])
  })

  test('carriage returns are trimmed off the path', () => {
    expect(
      survivors(
        '*** Begin Patch\r\n*** Add File: src/a.ts\r\n+const a = 1\r\n*** End Patch'
      )
    ).toEqual(['src/a.ts'])
  })

  test('a heredoc-wrapped patch is unwrapped, as upstream unwraps it', () => {
    expect(
      survivors(`cat <<EOF\n${patch('*** Add File: src/a.ts', '+x')}\nEOF`)
    ).toEqual(['src/a.ts'])
  })

  test('a quoted heredoc is unwrapped too', () => {
    expect(
      survivors(`<<'EOF'\n${patch('*** Add File: src/a.ts', '+x')}\nEOF`)
    ).toEqual(['src/a.ts'])
  })

  test.each([
    [
      'text after the end marker',
      `${patch('*** Delete File: src/a.ts')}\ntrailing`,
      'missing Begin/End markers',
    ],
    [
      'a heredoc with mismatched quotes',
      `<<'EOF"\n${patch('*** Delete File: src/a.ts')}\nEOF`,
      'missing Begin/End markers',
    ],
    [
      'no markers',
      '*** Add File: docs/adr/0103.md',
      'missing Begin/End markers',
    ],
    ['an unknown header', patch('*** Rename File: a.ts'), 'invalid patch line'],
    ['an empty add path', patch('*** Add File:   '), 'invalid add file path'],
    [
      'an empty delete path',
      patch('*** Delete File:  '),
      'invalid delete file path',
    ],
    [
      'an empty move path',
      patch('*** Update File: a.ts', '*** Move to:  '),
      'invalid move file path',
    ],
  ])('%s is malformed, never an empty set of paths', (_kind, text, reason) => {
    const malformed = failure(text)
    expect(malformed.tool).toBe('patch')
    expect(malformed.reason).toContain(reason)
  })

  test('a patch call with no patch text is malformed', () => {
    expect(
      Result.isFailure(
        EditedPaths.opencode({tool: 'patch', input: {}, output: {}})
      )
    ).toBe(true)
  })
})
