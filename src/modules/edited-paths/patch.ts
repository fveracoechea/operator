import {Result} from 'effect'

const BEGIN = '*** Begin Patch'
const END = '*** End Patch'
const ENVIRONMENT = '*** Environment ID:'
const ADD = '*** Add File:'
const DELETE = '*** Delete File:'
const UPDATE = '*** Update File:'
const MOVE = '*** Move to:'
const END_OF_FILE = '*** End of File'

/** A patch pasted inside a `cat <<EOF` wrapper, which upstream unwraps. */
const HEREDOC = /^(?:cat\s+)?<<(['"]?)(\w+)\1\s*\n([\s\S]*?)\n\2\s*$/u

interface Hunk {
  readonly survivors: readonly string[]
  readonly next: number
}

function pathAfter(header: string, prefix: string, what: string) {
  const path = header.slice(prefix.length).trim()
  return path === ''
    ? Result.fail(`invalid ${what} path`)
    : Result.succeed(path)
}

/**
 * The lines between the markers, which upstream requires to be the first and
 * last lines.
 */
function bodyLines(patchText: string) {
  const trimmed = patchText.trim()
  const lines = (HEREDOC.exec(trimmed)?.[3] ?? trimmed)
    .split('\n')
    .map(line => (line.endsWith('\r') ? line.slice(0, -1) : line))
  const marked =
    lines.length > 1 &&
    lines[0]?.trim() === BEGIN &&
    lines.at(-1)?.trim() === END
  return marked
    ? Result.succeed(lines.slice(1, -1))
    : Result.fail('missing Begin/End markers')
}

/**
 * Upstream trims a line of an add body before it asks whether the line is a
 * header, and only the end of a line of an update body, so an indented header
 * ends an add body and is a context line of an update body.
 */
function nextHeader(
  lines: readonly string[],
  from: number,
  body: 'add' | 'update'
) {
  const found = lines.findIndex((line, index) => {
    const header = body === 'add' ? line.trim() : line.trimEnd()
    return (
      index >= from &&
      (header.startsWith(ADD) ||
        header.startsWith(DELETE) ||
        header.startsWith(UPDATE))
    )
  })
  return found === -1 ? lines.length : found
}

/**
 * Only the destination of a move survives, and a move may follow `*** End of
 * File` lines.
 */
function readUpdate(lines: readonly string[], index: number) {
  const header = (lines[index] ?? '').trim()
  return Result.flatMap(pathAfter(header, UPDATE, 'update file'), path => {
    let next = index + 1
    while (lines[next]?.trimEnd() === END_OF_FILE) next++
    const moveLine = lines[next]?.trimEnd() ?? ''
    if (!moveLine.startsWith(MOVE))
      return Result.succeed<Hunk>({
        survivors: [path],
        next: nextHeader(lines, next, 'update'),
      })
    return Result.map(
      pathAfter(moveLine, MOVE, 'move file'),
      (moved): Hunk => ({
        survivors: [moved],
        next: nextHeader(lines, next + 1, 'update'),
      })
    )
  })
}

function readHunk(lines: readonly string[], index: number) {
  const header = (lines[index] ?? '').trim()
  if (header.startsWith(ADD))
    return Result.map(pathAfter(header, ADD, 'add file'), (path): Hunk => ({
      survivors: [path],
      next: nextHeader(lines, index + 1, 'add'),
    }))
  if (header.startsWith(DELETE))
    return Result.map(pathAfter(header, DELETE, 'delete file'), (): Hunk => ({
      survivors: [],
      next: index + 1,
    }))
  if (header.startsWith(UPDATE)) return readUpdate(lines, index)
  return Result.fail(`invalid patch line: ${header}`)
}

/**
 * The paths that exist after a patch in the grammar of
 * `packages/util/src/patch.ts` at OpenCode v2.5.1, read from its file headers
 * only.
 */
export function patchSurvivors(patchText: string) {
  return Result.flatMap(bodyLines(patchText), lines => {
    const survivors: string[] = []
    let index = (lines[0] ?? '').trim().startsWith(ENVIRONMENT) ? 1 : 0
    while (index < lines.length) {
      const hunk = readHunk(lines, index)
      if (Result.isFailure(hunk)) return Result.fail(hunk.failure)
      survivors.push(...hunk.success.survivors)
      index = hunk.success.next
    }
    return Result.succeed<readonly string[]>(survivors)
  })
}
