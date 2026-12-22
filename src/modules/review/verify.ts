import type {FileRanges, LineRange} from '../git/main.ts'
import type {Worktrees} from '../review-target/main.ts'
import type {
  CheckedRule,
  Escalation,
  Finding,
  FindingReport,
  ReviewerPlan,
  ReviewerReport,
  SourceKind,
  Verified,
  VerifiedFinding,
} from './schemas.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {withFingerprints} from './fingerprints.ts'
import {NICE_TO_HAVE_ONLY} from './schemas.ts'

export interface VerifyInput {
  readonly reviewer: ReviewerPlan
  readonly report: ReviewerReport
  readonly files: readonly FileRanges[]
  readonly worktrees: Worktrees
}

/** A Reviewer's plan with the report it gave. */
export interface Reported {
  readonly plan: ReviewerPlan
  readonly report: ReviewerReport
}

/** The verify Step, over every Reviewer that reported. */
export interface VerifyReportsInput extends Omit<
  VerifyInput,
  'reviewer' | 'report'
> {
  readonly reports: readonly Reported[]
}

/** The verify Step of one of the five, whose report holds findings. */
export interface ReportInput extends Omit<VerifyInput, 'report'> {
  readonly report: FindingReport
}

type Source = NonNullable<Finding['source']>

/** The rule kinds that each escalation kind may cite. */
const ESCALATES: Record<Escalation, readonly SourceKind[]> = {
  opinion: ['opinion'],
  principle: ['opinion'],
  adr: ['adr'],
  architecture: ['skill', 'code-style', 'pattern'],
}

const STRENGTH = 'Strength: principle'

const HEADING = /^#{1,6}\s/u

const FENCE = /^\s*(?:```|~~~)/u

const HEADING_MARKS = /^#+\s+|\s+#*$/gu

const DOC = /\.mdx?$/iu

const OPINIONS = 'engineering-opinions'

const ADRS = 'docs/adr/'

function headingText(line: string) {
  return line.replaceAll(HEADING_MARKS, '')
}

/** The index of each heading line outside a code fence. */
function headingLines(lines: readonly string[]) {
  let fenced = false
  return lines.flatMap((line, index) => {
    if (FENCE.test(line)) fenced = !fenced
    else if (!fenced && HEADING.test(line)) return [index]
    return []
  })
}

interface SectionInput {
  readonly text: string
  readonly heading: string
}

/**
 * The lines under a heading up to the next heading of any level, so a
 * subsection's strength never counts for its parent.
 */
function section(input: SectionInput): Option.Option<readonly string[]> {
  const lines = input.text.split('\n')
  const at = headingLines(lines)
  const start = at.find(
    index => headingText(lines[index] ?? '') === input.heading
  )
  if (start === undefined) return Option.none()
  return Option.some(
    lines.slice(
      start + 1,
      at.find(index => index > start)
    )
  )
}

/**
 * An opinion and an ADR fit only their own kind, so a Reviewer cannot cite a
 * plain opinion as a skill to escalate it without its strength.
 */
function fitsKind(kind: SourceKind, path: string) {
  const segments = path.split('/')
  const opinion = segments.includes(OPINIONS)
  const adr = path.startsWith(ADRS)
  if (kind === 'opinion') return opinion
  if (kind === 'adr') return adr
  if (opinion || adr) return false
  const skill = segments.includes('skills')
  return kind === 'skill' ? skill : !skill
}

/** A path inside the base worktree, or none for one that climbs out of it. */
function inside(path: string) {
  return !path.startsWith('/') && !path.split('/').includes('..')
}

interface CitedInput {
  readonly source: Source
  readonly base: string
}

interface Cited {
  readonly rule: CheckedRule
  readonly principle: boolean
}

function span(start: number, end: number) {
  return end > start ? `${start}-${end}` : `${start}`
}

const patternRule = Effect.fnUntraced(function* (input: CitedInput) {
  const {source, base} = input
  const {file, line} = source
  if (
    file === undefined ||
    line === undefined ||
    DOC.test(file) ||
    !inside(file)
  )
    return Option.none<Cited>()
  const text = yield* Files.readText(`${base}/${file}`)
  if (Option.isNone(text)) return Option.none<Cited>()
  const lines = text.value.replace(/\n$/u, '').split('\n')
  const end = Math.max(line, source.endLine ?? line)
  if (end > lines.length || (lines[line - 1] ?? '').trim() === '')
    return Option.none<Cited>()
  return Option.some<Cited>({
    rule: {kind: 'pattern', label: `${file}:${span(line, end)}`, path: file},
    principle: false,
  })
})

const fileRule = Effect.fnUntraced(function* (input: CitedInput) {
  const {source, base} = input
  const {file, heading, kind} = source
  if (file === undefined || !inside(file) || !fitsKind(kind, file))
    return Option.none<Cited>()
  if (kind === 'opinion' && heading === undefined) return Option.none<Cited>()
  const text = yield* Files.readText(`${base}/${file}`)
  if (Option.isNone(text)) return Option.none<Cited>()
  if (heading === undefined)
    return Option.some<Cited>({
      rule: {kind, label: file, path: file},
      principle: false,
    })
  const lines = section({text: text.value, heading})
  return Option.map(lines, found => ({
    rule: {kind, label: heading, path: file},
    principle: found.some(line => line.trim() === STRENGTH),
  }))
})

/** The rule a finding cites, when the base holds it. */
function citedRule(input: CitedInput) {
  const {source} = input
  if (source.kind === 'best-practice')
    return Effect.succeedSome<Cited>({
      rule: {kind: 'best-practice', label: 'best practice'},
      principle: false,
    })
  return source.kind === 'pattern' ? patternRule(input) : fileRule(input)
}

interface AnchorInput {
  readonly ranges: readonly LineRange[]
  readonly line: number
}

function nearest(input: AnchorInput) {
  const {ranges, line} = input
  let found: number | undefined
  for (const {start, end} of ranges) {
    const at = Math.min(Math.max(line, start), end)
    if (found === undefined || Math.abs(at - line) < Math.abs(found - line))
      found = at
  }
  return found
}

interface LinesInput {
  readonly text: string
  readonly start: number
  readonly end: number
}

function linesAt(input: LinesInput) {
  return input.text.split('\n').slice(input.start - 1, input.end)
}

type Unfingerprinted = Omit<VerifiedFinding, 'fingerprint'>

interface CheckInput {
  readonly finding: Finding
  readonly input: ReportInput
}

type Checked =
  | {readonly kind: 'kept'; readonly finding: Unfingerprinted}
  | {readonly kind: 'out-of-scope'}
  | {readonly kind: 'unanchored'}
  | {readonly kind: 'earlier'}

interface OnLineInput {
  readonly files: readonly FileRanges[]
  readonly file: string
  readonly line: number
}

function rangesOf(input: Omit<OnLineInput, 'line'>) {
  return input.files.find(({path}) => path === input.file)?.ranges ?? []
}

function onLine(input: OnLineInput) {
  return rangesOf(input).find(
    ({start, end}) => input.line >= start && input.line <= end
  )
}

/**
 * The finding with its tier forced where its category is never a blocker,
 * only a rule the base holds, and an escalation only that rule allows.
 */
const ruled = Effect.fnUntraced(function* (checkInput: CheckInput) {
  const {finding, input} = checkInput
  const {source, escalation, endLine: _endLine, ...rest} = finding
  const tier = NICE_TO_HAVE_ONLY.includes(finding.category)
    ? 'nice-to-have'
    : finding.tier
  const cited =
    source === undefined
      ? Option.none<Cited>()
      : yield* citedRule({source, base: input.worktrees.base.path})
  const escalates =
    tier === 'blocker' &&
    escalation !== undefined &&
    Option.isSome(cited) &&
    ESCALATES[escalation].includes(cited.value.rule.kind) &&
    (cited.value.rule.kind !== 'opinion' || cited.value.principle)
  return {
    ...rest,
    tier,
    reviewer: input.reviewer.reviewer,
    ...(Option.isSome(cited) ? {rule: cited.value.rule} : {}),
    ...(escalates ? {escalation} : {}),
  }
})

const check = Effect.fnUntraced(function* (checkInput: CheckInput) {
  const {finding, input} = checkInput
  const {endLine, line} = finding
  const lines = input.reviewer.lines ?? input.files
  const ranges = rangesOf({files: lines, file: finding.file})
  const range = onLine({files: lines, file: finding.file, line})
  if (
    range === undefined &&
    onLine({files: input.files, file: finding.file, line}) !== undefined
  )
    return {kind: 'earlier'} satisfies Checked
  const head = yield* Files.readText(
    `${input.worktrees.head.path}/${finding.file}`
  )
  const text = Option.getOrElse(head, () => '')
  const checked = yield* ruled(checkInput)
  if (range !== undefined) {
    const spans = endLine !== undefined && endLine > line
    const end = spans ? Math.min(endLine, range.end) : line
    return {
      kind: 'kept',
      finding: {
        ...checked,
        ...(spans ? {endLine: end} : {}),
        anchor: linesAt({text, start: line, end}),
      },
    } satisfies Checked
  }
  if (checked.tier !== 'blocker')
    return {kind: 'out-of-scope'} satisfies Checked
  const moved = nearest({ranges, line})
  if (moved === undefined) return {kind: 'unanchored'} satisfies Checked
  return {
    kind: 'kept',
    finding: {
      ...checked,
      line: moved,
      moved: true,
      anchor: linesAt({text, start: line, end: endLine ?? line}),
    },
  } satisfies Checked
})

/**
 * Keeps each finding on a line its Reviewer reviewed, drops one on a line an
 * earlier Round read, moves a blocker off every added line to the nearest
 * reviewed one, keeps verdicts only on the Reviewer's own threads, and keeps a
 * cited rule only when the base worktree holds it, so a wrong citation can
 * never escalate a finding.
 */
export const verifyReport = Effect.fn('Review.verify')(function* (
  input: ReportInput
) {
  const {reviewer, report} = input
  const findings: readonly Finding[] = report.findings
  const checked = yield* Effect.forEach(
    findings,
    finding => check({finding, input}),
    {
      concurrency: 'unbounded',
    }
  )
  const kept = checked.flatMap(result =>
    result.kind === 'kept' ? [result.finding] : []
  )
  const reported = report.adrChecks ?? []
  const threads = new Set(
    (reviewer.threads ?? []).map(({fingerprint}) => fingerprint)
  )
  const verdicts = (report.verdicts ?? []).filter(({fingerprint}) =>
    threads.has(fingerprint)
  )
  const earlier = checked.filter(result => result.kind === 'earlier').length
  return {
    reviewer: reviewer.reviewer,
    findings: yield* withFingerprints(kept),
    outOfScope: checked.filter(result => result.kind === 'out-of-scope').length,
    unanchored: findings
      .filter((_, index) => checked[index]?.kind === 'unanchored')
      .map(({title, file}) => ({title, file})),
    adrChecks: [
      ...reported,
      ...reviewer.adrs
        .filter(adr => !reported.some(found => found.adr === adr))
        .map(adr => ({adr, verdict: 'missing' as const})),
    ],
    ...(threads.size === 0 ? {} : {verdicts}),
    ...(earlier === 0 ? {} : {earlier}),
  } satisfies Verified
})
