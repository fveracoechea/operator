import type {FileRanges, LineRange} from './schemas.ts'

const ESCAPES: Readonly<Record<string, number>> = {
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
  '\\': 0x5c,
  '"': 0x22,
}

const OCTAL = /^[0-7]{3}$/u

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u

/**
 * Reads a C-quoted path from a diff header, which git writes for a path with a
 * quote, a backslash or a control character even with `core.quotePath=false`.
 */
function unquote(body: string) {
  const bytes: number[] = []
  const encoder = new TextEncoder()
  for (let index = 0; index < body.length; index++) {
    const char = body.charAt(index)
    if (char !== '\\') {
      bytes.push(...encoder.encode(char))
      continue
    }
    index += 1
    const next = body.charAt(index)
    const escape = ESCAPES[next]
    if (escape !== undefined) {
      bytes.push(escape)
      continue
    }
    const octal = body.slice(index, index + 3)
    if (!OCTAL.test(octal)) return undefined
    bytes.push(Number.parseInt(octal, 8))
    index += 2
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/**
 * The path of a `+++ b/<path>` header, or undefined for a header it cannot
 * read, so the hunks below it never count for the previous file.
 */
function headerPath(header: string) {
  const raw = header.endsWith('\t') ? header.slice(0, -1) : header
  const path =
    raw.startsWith('"') && raw.endsWith('"') && raw.length > 1
      ? unquote(raw.slice(1, -1))
      : raw
  if (path === undefined || !path.startsWith('b/')) return undefined
  return path.slice(2)
}

/**
 * The lines each file adds or changes in a `git diff -U0` patch, in the new
 * file's numbering, leaving out files that only lose lines; a `+++` line is a
 * header only before its file's first hunk, since inside one it adds a line
 * that starts with `++`.
 */
export function parseAddedRanges(patch: string): readonly FileRanges[] {
  const files: {path: string; ranges: LineRange[]}[] = []
  let current: {path: string; ranges: LineRange[]} | undefined
  let inHeader = false
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) inHeader = true
    if (inHeader && line.startsWith('+++ ')) {
      const path = headerPath(line.slice(4))
      current = path === undefined ? undefined : {path, ranges: []}
      if (current !== undefined) files.push(current)
      continue
    }
    const hunk = HUNK.exec(line)
    if (hunk !== null) inHeader = false
    if (hunk === null || current === undefined) continue
    const start = Number(hunk[1])
    const count = hunk[2] === undefined ? 1 : Number(hunk[2])
    if (count > 0) current.ranges.push({start, end: start + count - 1})
  }
  return files.filter(file => file.ranges.length > 0)
}
