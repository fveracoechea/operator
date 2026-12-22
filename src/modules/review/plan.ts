import type {FileRanges} from '../git/main.ts'
import type {Plan, ReviewerId, ReviewerPlan, Settings} from './schemas.ts'

import {ROSTER} from './roster.ts'

export interface PlanInput {
  readonly files: readonly FileRanges[]
  readonly settings: Settings
}

/**
 * Lockfiles, snapshots and source maps, which a tool writes and no Reviewer
 * reads.
 */
const GENERATED = [
  '**/*.lock',
  '**/bun.lockb',
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/*.snap',
  '**/__snapshots__/**',
  '**/*.map',
].map(pattern => new Bun.Glob(pattern))

function vendoredBy(settings: Settings) {
  const folders = (settings.vendored ?? []).map(folder =>
    folder.endsWith('/') ? folder : `${folder}/`
  )
  return (path: string) => folders.some(folder => path.startsWith(folder))
}

/**
 * The changed files a review leaves out because they lie in a folder that the
 * `vendored` setting lists.
 */
export function vendoredIn(input: PlanInput) {
  const isVendored = vendoredBy(input.settings)
  return input.files.filter(({path}) => isVendored(path))
}

interface MatchesInput {
  readonly patterns: readonly string[]
  readonly paths: readonly string[]
}

function matches(input: MatchesInput) {
  const {patterns, paths} = input
  return patterns.some(pattern => {
    const glob = new Bun.Glob(pattern)
    return paths.some(path => glob.match(path))
  })
}

interface ReviewerInput {
  readonly reviewer: ReviewerId
  readonly settings: Settings
  readonly paths: readonly string[]
}

function planOf(input: ReviewerInput): ReviewerPlan {
  const {reviewer, settings, paths} = input
  const guidance = settings[reviewer] ?? {}
  const adrs = Object.entries(settings.adrs ?? {})
    .filter(
      ([, mapping]) =>
        mapping.reviewers.includes(reviewer) &&
        matches({patterns: mapping.paths, paths})
    )
    .map(([adr]) => adr)
    .toSorted()
  const context =
    reviewer === 'review-accessibility'
      ? settings['accessibility-project-context']
      : settings['project-context']
  return {
    reviewer,
    skills: guidance.skills ?? [],
    docs: guidance.docs ?? [],
    adrs,
    ...(context === undefined ? {} : {context}),
  }
}

/**
 * Plans every Reviewer on the whole diff, from the settings at the base, with
 * an opt-in Reviewer only when `reviewers` lists it.
 */
export function planReview(input: PlanInput): Plan {
  const {settings} = input
  const isVendored = vendoredBy(settings)
  const files = input.files.filter(
    ({path}) => !isVendored(path) && !GENERATED.some(glob => glob.match(path))
  )
  const paths = files.map(({path}) => path)
  return {
    files,
    reviewers: [
      ...ROSTER.map(({id}) => planOf({reviewer: id, settings, paths})),
      ...[...new Set(settings.reviewers)].map(reviewer => ({
        reviewer,
        skills: [],
        docs: [],
        adrs: [],
      })),
    ],
  }
}
