import type {MarkerRule} from '../../src/modules/review/main.ts'
import type {LedgerPull} from './ledger.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../src/lib/files.ts'
import {PackageRoot} from '../../src/lib/package-root.ts'
import {Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'

const OPERATOR = 'fveracoechea/operator'
const SERVER = 'https://github.com'

/** A cited rule's key without a ref, its link, and the repository it is in. */
export interface RuleLink {
  readonly key: string
  readonly url: string
  readonly repo: string
}

export interface RuleOfInput {
  readonly rule: MarkerRule
  readonly repo: string
}

export type RuleLinks = (input: RuleOfInput) => RuleLink | undefined

function encodePath(path: string) {
  return path
    .split('/')
    .map(segment =>
      encodeURIComponent(segment).replaceAll('(', '%28').replaceAll(')', '%29')
    )
    .join('/')
}

/** The rule of today's poster, whose link points at the file at some ref. */
function linked(url: string): RuleLink | undefined {
  const match =
    /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/blob\/[^/]+\/([^#]+)(#.*)?$/u.exec(url)
  if (!match) return undefined
  const [, repo = '', path = '', anchor = ''] = match
  return {key: `${repo}/${decodeURIComponent(path)}${anchor}`, url, repo}
}

/** The lines a pattern's label names, as GitHub links them. */
function linesOf(label: string) {
  const [start, end] = /:(\d+)(?:-(\d+))?$/u.exec(label)?.slice(1) ?? []
  if (start === undefined) return ''
  return end === undefined ? `#L${start}` : `#L${start}-L${end}`
}

interface Known {
  readonly folders: ReadonlyMap<string, string>
  readonly files: ReadonlySet<string>
  readonly anchors: ReadonlyMap<string, string>
}

interface PlacedInput extends RuleOfInput {
  readonly path: string
}

/**
 * The operator file an Agent Directory's copy of an operator skill came from,
 * and none for a file operator's skill of that name does not hold, which is a
 * project's own skill.
 */
function operatorFile(known: Known, path: string) {
  const directory = Skills.agentDirectories.find(dir =>
    path.startsWith(`${dir}/`)
  )
  if (directory === undefined) return undefined
  const [skill = '', ...rest] = path.slice(directory.length + 1).split('/')
  const folder = known.folders.get(skill)
  const file = folder === undefined ? undefined : [folder, ...rest].join('/')
  return file !== undefined && known.files.has(file) ? file : undefined
}

function placed(known: Known, input: PlacedInput): RuleLink {
  const {rule, path} = input
  const anchor =
    rule.kind === 'pattern'
      ? linesOf(rule.label)
      : rule.label === path
        ? ''
        : `#${known.anchors.get(rule.label) ?? ''}`
  const operator = operatorFile(known, path)
  const repo = operator === undefined ? input.repo : OPERATOR
  const file = operator ?? path
  const ref = operator === undefined ? 'HEAD' : 'main'
  return {
    key: `${repo}/${file}${anchor}`,
    url: `${SERVER}/${repo}/blob/${ref}/${encodePath(file)}${anchor}`,
    repo,
  }
}

function ruleOf(known: Known, input: RuleOfInput) {
  const {rule} = input
  if (rule.url !== undefined) return linked(rule.url)
  return rule.path === undefined
    ? undefined
    : placed(known, {...input, path: rule.path})
}

/** The rule of each finding that opens a thread, as the poster marked it. */
function citedRules(pulls: readonly LedgerPull[]) {
  return pulls.flatMap(pull =>
    pull.threads.flatMap(thread => {
      const marker = Review.readFindingMarker(
        (thread.comments[0]?.body ?? '').trimEnd()
      )
      return Option.isSome(marker) && marker.value.rule !== undefined
        ? [marker.value.rule]
        : []
    })
  )
}

const operatorSkills = Effect.gen(function* () {
  const files = yield* Files.glob({
    cwd: `${PackageRoot.path}/skills`,
    pattern: '**/*',
  })
  const folders = new Map(
    files
      .filter(file => file.endsWith('/SKILL.md'))
      .map(file => {
        const folder = file.slice(0, -'/SKILL.md'.length)
        return [folder.split('/').at(-1) ?? '', `skills/${folder}`] as const
      })
  )
  return {folders, files: new Set(files.map(file => `skills/${file}`))}
})

/**
 * The lookup of where each cited rule lives, which maps an operator skill a
 * Round cites from an Agent Directory back to its file in operator, so it keys
 * as the old poster's link to that file did and its counts join across the
 * cutover.
 *
 * @see tooling/README.md, section `review-ledger/rules.ts`
 */
export const ruleLinks = Effect.fn('ReviewLedger.ruleLinks')(function* (
  pulls: readonly LedgerPull[]
) {
  const skills = yield* Skills
  const headings = [
    ...new Set(
      citedRules(pulls).flatMap(rule =>
        rule.url === undefined && rule.path !== undefined ? [rule.label] : []
      )
    ),
  ]
  const anchors = yield* Effect.forEach(headings, heading =>
    Effect.map(skills.anchor({heading}), anchor => [heading, anchor] as const)
  )
  const known: Known = {
    ...(yield* operatorSkills),
    anchors: new Map(anchors),
  }
  return ((input: RuleOfInput) => ruleOf(known, input)) satisfies RuleLinks
})

/** The lookup for markers that each link their rule, as today's poster wrote. */
export function linkedOnly(input: RuleOfInput) {
  return input.rule.url === undefined ? undefined : linked(input.rule.url)
}
