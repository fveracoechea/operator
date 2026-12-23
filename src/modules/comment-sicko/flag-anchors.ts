import type {LineRange} from '../git/main.ts'
import type {ReshapeFlag, Scope} from './schemas.ts'

import {lineOf, occurrences, reachOf} from './place-deletions.ts'

export interface AnchorFlagsInput {
  readonly texts: ReadonlyMap<string, string>
  readonly scope: Scope
  readonly flags: readonly ReshapeFlag[]
}

/** A Reshape Flag, the head line of the symbol it names, and that line's code. */
export interface AnchoredFlag {
  readonly flag: ReshapeFlag
  readonly line: number
  readonly code: string
}

export interface AnchoredFlags {
  readonly flags: readonly AnchoredFlag[]
  readonly outOfScope: number
}

const REGEX_SYNTAX = /[$()*+.?[\\\]^{|}]/gu

function inReach(ranges: readonly LineRange[] | 'whole', line: number) {
  return (
    ranges === 'whole' ||
    ranges.some(({start, end}) => start <= line && line <= end)
  )
}

interface FlagInput {
  readonly source: string
  readonly ranges: readonly LineRange[] | 'whole'
  readonly flag: ReshapeFlag
}

/**
 * The reviewed line nearest the flagged comment that names the symbol as a
 * whole word, or the comment's own line when no reviewed line names it, and
 * none for a comment the file does not hold, which no check can confirm.
 */
function anchorOf(input: FlagInput) {
  const {source, ranges, flag} = input
  const word = new RegExp(
    String.raw`(?:^|[^\w$])${flag.symbol.trim().replaceAll(REGEX_SYNTAX, String.raw`\$&`)}(?:$|[^\w$])`,
    'u'
  )
  const named = source
    .split('\n')
    .flatMap((text, index) =>
      word.test(text) && inReach(ranges, index + 1) ? [index + 1] : []
    )
  const [found] = occurrences(source, flag.comment.trim())
  const comment = found === undefined ? undefined : lineOf(source, found.start)
  if (comment === undefined) return undefined
  const [nearest] = named.toSorted((a, b) => {
    const distance = Math.abs(a - comment) - Math.abs(b - comment)
    return distance === 0 ? Number(a < comment) - Number(b < comment) : distance
  })
  return nearest ?? (inReach(ranges, comment) ? comment : undefined)
}

/**
 * Anchors each Reshape Flag on a reviewed line of its symbol, and counts the
 * flags with none.
 */
export function anchorFlags(input: AnchorFlagsInput): AnchoredFlags {
  const reach = reachOf(input.scope)
  const anchored = input.flags.map(flag => {
    const source = input.texts.get(flag.path)
    const ranges = reach.get(flag.path)
    if (source === undefined || ranges === undefined) return {flag}
    return {flag, line: anchorOf({source, ranges, flag})}
  })
  const flags = anchored.flatMap(({flag, line}) => {
    const code = input.texts.get(flag.path)?.split('\n')[(line ?? 0) - 1]
    return line === undefined || code === undefined ? [] : [{flag, line, code}]
  })
  return {flags, outOfScope: input.flags.length - flags.length}
}
