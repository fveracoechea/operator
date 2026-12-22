import type {
  RosterId,
  RoundThread,
  Verified,
  VerifiedFinding,
} from './schemas.ts'

import {Schema} from 'effect'

import {byRank} from './conclude.ts'
import {threadKey} from './machine.ts'
import {isOptIn} from './roster.ts'
import {LIMITS} from './round-body.ts'
import {ReviewerId} from './schemas.ts'

const DESIGN_SYSTEM_GAP = 'design-system-gap'

const isFiveReviewer = Schema.is(ReviewerId)

export interface Merged extends VerifiedFinding {
  readonly alsoBy: readonly RosterId[]
}

interface LineKeyInput {
  readonly file: string
  readonly line: number
}

function lineKey(input: LineKeyInput) {
  return `${input.file}:${input.line}`
}

const TIER_RANK = {blocker: 0, 'nice-to-have': 1} as const

/**
 * Two Reviewers that start on the same line report one root cause, so the
 * higher tier stays and names the others, while a moved blocker shares its
 * line by chance and never merges.
 */
function mergeDuplicates(candidates: readonly VerifiedFinding[]): Merged[] {
  const groups = new Map<string, VerifiedFinding[]>()
  for (const finding of candidates.filter(({moved}) => moved !== true)) {
    const key = lineKey(finding)
    groups.set(key, [...(groups.get(key) ?? []), finding])
  }
  const moved = candidates
    .filter(({moved: isMoved}) => isMoved === true)
    .map(finding => [finding])
  return [...groups.values(), ...moved].flatMap(group => {
    const [lead, ...others] = group.toSorted(
      (a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier]
    )
    return lead === undefined
      ? []
      : [{...lead, alsoBy: others.map(({reviewer}) => reviewer)}]
  })
}

export interface NewFindingsInput {
  readonly threads: readonly RoundThread[]
  readonly verified: readonly Verified[]
}

export interface Found {
  readonly blockers: readonly Merged[]
  readonly nice: readonly Merged[]
  readonly gaps: readonly Merged[]
  readonly comments: readonly Merged[]
  readonly duplicates: number
  readonly again: number
  readonly overNice: number
  readonly overGaps: number
}

/**
 * The findings no earlier thread holds, where a finding on the line of
 * another Reviewer's open thread of the same or a higher tier is a duplicate,
 * and an opt-in Reviewer's findings, such as Comment Sicko's suggestions,
 * never merge, never count as duplicates and are never capped.
 */
export function newFindings(input: NewFindingsInput): Found {
  const {threads, verified} = input
  const known = new Set(threads.map(thread => threadKey(thread)))
  const openAt = threads.filter(
    ({resolved, moved, reviewer}) =>
      !resolved && moved !== true && isFiveReviewer(reviewer)
  )
  const closed = new Set(
    threads.filter(({resolved}) => resolved).map(thread => threadKey(thread))
  )
  const all = verified.flatMap(({findings}) => findings)
  const unknown = all.filter(finding => !known.has(threadKey(finding)))
  const reported = unknown.filter(({reviewer}) => !isOptIn(reviewer))
  const candidates = reported.filter(
    finding =>
      finding.moved === true ||
      !openAt.some(
        thread =>
          thread.file === finding.file &&
          thread.line === finding.line &&
          thread.reviewer !== finding.reviewer &&
          TIER_RANK[thread.tier] <= TIER_RANK[finding.tier]
      )
  )
  const merged = mergeDuplicates(candidates).toSorted(byRank)
  const nice = merged.filter(
    ({tier, category}) =>
      tier === 'nice-to-have' && category !== DESIGN_SYSTEM_GAP
  )
  const gaps = merged.filter(
    ({tier, category}) =>
      tier === 'nice-to-have' && category === DESIGN_SYSTEM_GAP
  )
  return {
    blockers: merged.filter(({tier}) => tier === 'blocker'),
    nice: nice.slice(0, LIMITS.nice),
    gaps: gaps.slice(0, LIMITS.gaps),
    comments: unknown
      .filter(({reviewer}) => isOptIn(reviewer))
      .toSorted(byRank)
      .map(finding => ({...finding, alsoBy: []})),
    duplicates: reported.length - merged.length,
    again: all.filter(finding => closed.has(threadKey(finding))).length,
    overNice: Math.max(0, nice.length - LIMITS.nice),
    overGaps: Math.max(0, gaps.length - LIMITS.gaps),
  }
}
