import type {LineRange} from '../git/main.ts'
import type {Deletion, Scope, Skip, SkipReason} from './schemas.ts'

import {Match} from 'effect'

import {ToolDirectives} from '../../lib/tool-directives.ts'

export interface PlaceInput {
  readonly texts: ReadonlyMap<string, string>
  readonly scope: Scope
  readonly deletions: readonly Deletion[]
}

export interface Placed {
  readonly texts: ReadonlyMap<string, string>
  readonly deletions: readonly Deletion[]
  readonly skips: readonly Skip[]
}

interface Span {
  readonly start: number
  readonly end: number
}

interface Numbered {
  readonly index: number
  readonly deletion: Deletion
}

interface Outcome {
  readonly index: number
  readonly deletion: Deletion
  readonly reason?: SkipReason
}

interface FileInput {
  readonly source: string | undefined
  readonly ranges: readonly LineRange[] | 'whole'
  readonly group: readonly Numbered[]
}

interface FileResult {
  readonly text?: string
  readonly outcomes: readonly Outcome[]
}

interface TextInput {
  readonly source: string
  readonly ranges: readonly LineRange[] | 'whole'
  readonly text: string
  readonly count: number
  readonly chosen: readonly Span[]
}

/** The lines in reach per file: a diff's added ranges, or a sweep's whole files. */
export function reachOf(
  scope: Scope
): ReadonlyMap<string, readonly LineRange[] | 'whole'> {
  return Match.valueTags(scope, {
    Diff: ({files}) => new Map(files.map(({path, ranges}) => [path, ranges])),
    Sweep: ({paths}) => new Map(paths.map(path => [path, 'whole' as const])),
  })
}

function groupBy<A>(items: readonly A[], keyOf: (item: A) => string) {
  const groups = new Map<string, A[]>()
  for (const item of items) {
    const key = keyOf(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/**
 * One whole comment, where a block comment ends at its first `*\/`, so a span
 * from one block comment to the end of a later one, with code between, is none.
 */
function isComment(text: string) {
  if (text.startsWith('{/*'))
    return text.endsWith('}') && text.indexOf('*/', 3) === text.length - 3
  if (text.startsWith('/*')) return text.indexOf('*/', 2) === text.length - 2
  return text.split('\n').every(line => line.trimStart().startsWith('//'))
}

/** Every place the text starts, where a line comment also runs to its line end. */
export function occurrences(source: string, text: string) {
  const found: Span[] = []
  for (
    let at = source.indexOf(text);
    at !== -1;
    at = source.indexOf(text, at + 1)
  ) {
    const end = at + text.length
    const next = source[end]
    if (!text.startsWith('//') || next === undefined || /[\r\n]/u.test(next))
      found.push({start: at, end})
  }
  return found
}

export function lineOf(source: string, index: number) {
  return source.slice(0, index).split('\n').length
}

function isWithin(source: string, ranges: readonly LineRange[], span: Span) {
  const first = lineOf(source, span.start)
  const last = lineOf(source, span.end - 1)
  return Array.from(
    {length: last - first + 1},
    (_, offset) => first + offset
  ).every(line => ranges.some(({start, end}) => start <= line && line <= end))
}

function overlaps(a: Span, b: Span) {
  return a.start < b.end && b.start < a.end
}

/**
 * The spans of one comment text when the report names every copy in reach,
 * or why it cannot.
 */
function placeText(input: TextInput): readonly Span[] | SkipReason {
  const {source, ranges, text, count, chosen} = input
  if (!isComment(text)) return 'unplaceable'
  const all = occurrences(source, text)
  const reach =
    ranges === 'whole'
      ? all
      : all.filter(span => isWithin(source, ranges, span))
  if (reach.length === 0 && all.length > 0) return 'out-of-scope'
  const free = reach.every(span => !chosen.some(taken => overlaps(taken, span)))
  return reach.length === count && free ? reach : 'unplaceable'
}

/**
 * What deleting a span removes: its whole lines when nothing else is on them,
 * otherwise the span and the blank space between it and the code.
 */
function cutOf(source: string, span: Span): Span {
  const lineStart = source.lastIndexOf('\n', span.start - 1) + 1
  const newline = source.indexOf('\n', span.end)
  const lineEnd = newline === -1 ? source.length : newline
  const before = source.slice(lineStart, span.start)
  const after = source.slice(span.end, lineEnd)
  if (before.trim() === '' && after.trim() === '')
    return {start: lineStart, end: newline === -1 ? lineEnd : newline + 1}
  if (before.trim() === '')
    return {start: span.start, end: lineEnd - after.trimStart().length}
  return {start: lineStart + before.trimEnd().length, end: span.end}
}

function removeSpans(source: string, spans: readonly Span[]) {
  const cuts = spans
    .map(span => cutOf(source, span))
    .toSorted((a, b) => a.start - b.start)
  let text = ''
  let at = 0
  for (const cut of cuts) {
    if (cut.start > at) text += source.slice(at, cut.start)
    at = Math.max(at, cut.end)
  }
  return text + source.slice(at)
}

function placeFile(input: FileInput): FileResult {
  const {source, ranges, group} = input
  if (source === undefined)
    return {
      outcomes: group.map(numbered => ({...numbered, reason: 'unplaceable'})),
    }
  const chosen: Span[] = []
  const outcomes: Outcome[] = []
  const byText = groupBy(group, ({deletion}) => deletion.text.trim())
  for (const [text, same] of byText) {
    const placed = placeText({source, ranges, text, count: same.length, chosen})
    if (typeof placed === 'string')
      outcomes.push(...same.map(numbered => ({...numbered, reason: placed})))
    else {
      chosen.push(...placed)
      outcomes.push(...same)
    }
  }
  if (chosen.length === 0) return {outcomes}
  return {text: removeSpans(source, chosen), outcomes}
}

/**
 * Removes each deletion the report names from the file texts, skipping one
 * that holds a directive, lies out of scope or cannot be placed exactly, where
 * a text found more often than the report names it counts as unplaceable.
 */
export function placeDeletions(input: PlaceInput): Placed {
  const {texts, scope, deletions} = input
  const reach = reachOf(scope)
  const outcomes: Outcome[] = []
  const candidates: Numbered[] = []
  for (const [index, deletion] of deletions.entries()) {
    const reason =
      ToolDirectives.kindIn(deletion.text) ??
      (reach.has(deletion.path) ? undefined : 'out-of-scope')
    if (reason === undefined) candidates.push({index, deletion})
    else outcomes.push({index, deletion, reason})
  }
  const changed = new Map<string, string>()
  const byPath = groupBy(candidates, ({deletion}) => deletion.path)
  for (const [path, group] of byPath) {
    const file = placeFile({
      source: texts.get(path),
      ranges: reach.get(path) ?? 'whole',
      group,
    })
    outcomes.push(...file.outcomes)
    if (file.text !== undefined) changed.set(path, file.text)
  }
  const ordered = outcomes.toSorted((a, b) => a.index - b.index)
  return {
    texts: changed,
    deletions: ordered
      .filter(({reason}) => reason === undefined)
      .map(({deletion}) => deletion),
    skips: ordered.flatMap(({deletion, reason}) =>
      reason === undefined ? [] : [{...deletion, reason}]
    ),
  }
}

/**
 * A placed deletion as the head lines it touches and what is left of them,
 * where no line left means the deletion removes the lines whole.
 */
export interface Cut {
  readonly path: string
  readonly text: string
  readonly start: number
  readonly end: number
  readonly lines: readonly string[]
  readonly replacement: readonly string[]
}

interface LineCutInput {
  readonly source: string
  readonly span: Span
  readonly deletion: Deletion
}

function lineCut(input: LineCutInput): Cut {
  const {source, span, deletion} = input
  const cut = cutOf(source, span)
  const from = source.lastIndexOf('\n', cut.start - 1) + 1
  const endsLine = cut.end === source.length || source[cut.end - 1] === '\n'
  const whole = from === cut.start && endsLine
  const newline = source.indexOf('\n', cut.end)
  const lineEnd = newline === -1 ? source.length : newline
  const to = whole && source[cut.end - 1] === '\n' ? cut.end - 1 : lineEnd
  const start = lineOf(source, from)
  const lines = source.slice(from, to).split('\n')
  return {
    path: deletion.path,
    text: deletion.text,
    start,
    end: start + lines.length - 1,
    lines,
    replacement: whole
      ? []
      : `${source.slice(from, cut.start)}${source.slice(cut.end, to)}`.split(
          '\n'
        ),
  }
}

interface Placement {
  readonly span: Span
  readonly cut: Cut
}

/**
 * One cut for the deletions that share a line, since two suggestions on one
 * line conflict when a developer applies them together.
 */
function joined(source: string, group: readonly Placement[]): readonly Cut[] {
  const [first] = group
  if (first === undefined) return []
  if (group.length === 1) return [first.cut]
  const start = Math.min(...group.map(({cut}) => cut.start))
  const end = Math.max(...group.map(({cut}) => cut.end))
  const all = source.split('\n')
  const lines = all.slice(start - 1, end)
  const offset = all.slice(0, start - 1).join('\n').length + Number(start > 1)
  const left = removeSpans(
    lines.join('\n'),
    group.map(({span}) => ({
      start: span.start - offset,
      end: span.end - offset,
    }))
  ).replace(/\n$/u, '')
  return [
    {
      ...first.cut,
      start,
      end,
      lines,
      replacement: left.trim() === '' ? [] : left.split('\n'),
    },
  ]
}

/** The placements of one file, grouped where their lines overlap. */
function sharing(placements: readonly Placement[]) {
  const groups: Placement[][] = []
  let reach = 0
  for (const placement of placements.toSorted(
    (a, b) => a.cut.start - b.cut.start
  )) {
    const last = groups.at(-1)
    if (last !== undefined && placement.cut.start <= reach) last.push(placement)
    else groups.push([placement])
    reach = Math.max(reach, placement.cut.end)
  }
  return groups
}

/**
 * Where each deletion Apply placed cuts its file, found the way Apply found
 * it, so a deletion maps to the head lines a suggestion replaces.
 */
export function cutsOf(input: PlaceInput): readonly Cut[] {
  const reach = reachOf(input.scope)
  const byPath = groupBy(input.deletions, ({path}) => path)
  return [...byPath]
    .flatMap(([path, group]) => {
      const source = input.texts.get(path)
      if (source === undefined) return []
      const ranges = reach.get(path) ?? 'whole'
      const chosen: Span[] = []
      const placements = [...groupBy(group, ({text}) => text.trim())].flatMap(
        ([text, same]) => {
          const placed = placeText({
            source,
            ranges,
            text,
            count: same.length,
            chosen,
          })
          if (typeof placed === 'string') return []
          chosen.push(...placed)
          return placed.flatMap((span, index): Placement[] => {
            const deletion = same[index]
            return deletion === undefined
              ? []
              : [{span, cut: lineCut({source, span, deletion})}]
          })
        }
      )
      return sharing(placements).flatMap(shared => joined(source, shared))
    })
    .toSorted((a, b) => {
      const paths = a.path.localeCompare(b.path)
      return paths === 0 ? a.start - b.start : paths
    })
}

interface PresentInput {
  readonly source: string
  readonly text: string
  readonly ranges?: readonly LineRange[]
}

/**
 * Whether a file still holds a comment's exact text, as Apply would find it,
 * and on one of `ranges` when given, so the same text elsewhere in the file
 * does not count.
 */
export function isPresent(input: PresentInput) {
  const {source, ranges} = input
  const found = occurrences(source, input.text.trim())
  if (ranges === undefined) return found.length > 0
  return found.some(span => {
    const line = lineOf(source, span.start)
    return ranges.some(({start, end}) => start <= line && line <= end)
  })
}
