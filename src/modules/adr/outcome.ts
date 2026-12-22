import type {Sha} from '../git/main.ts'
import type {
  AdrChanges,
  AdrEntry,
  AdrFinding,
  CriticReport,
  Outcome,
} from './schemas.ts'

import {Match} from 'effect'

import {Markdown} from '../../lib/markdown.ts'
import {Redact} from '../../lib/redact.ts'
import {Outcome as Outcomes} from './schemas.ts'

export interface ConcludeInput {
  readonly changes: AdrChanges
  readonly numbering: readonly AdrEntry[]
  readonly report: CriticReport
}

export interface CommentInput {
  readonly outcome: Outcome
  readonly head: Sha
  readonly runUrl?: string
}

/** The body Publish writes, and whether it may create the comment. */
export interface Comment {
  readonly body: string
  readonly create: boolean
}

export interface SummaryInput {
  readonly name: string
  readonly outcome: Outcome
}

const HEADING = '## ADR review'

/**
 * GitHub rejects a comment over 65,536 characters, so a longer one is cut
 * with room for this line and the marker.
 */
const COMMENT_LIMIT = 60_000

const CUT =
  '_The report is cut here to fit one comment. `adr-review.md` in the run folder holds all of it._'

const LABELS: Readonly<Record<AdrFinding['check'], string>> = {
  'is-an-adr': 'is an ADR',
  operation: 'operation',
  'house-shape': 'house shape',
  'rename-test': 'rename test',
  numbering: 'numbering',
  'regular-file': 'regular file',
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/**
 * One entry per changed file in the diff's order, then `docs/adr` and any
 * other file a finding names, with the numbering findings first, unless the
 * adr-critic's report leaves a changed file out, which is no judgment.
 */
export function conclude(input: ConcludeInput): Outcome {
  const {changes, numbering, report} = input
  const findings = new Map<string, AdrFinding[]>()
  for (const {path, findings: found} of [...numbering, ...report.adrs])
    findings.set(path, [...(findings.get(path) ?? []), ...found])
  const changed = changes.changes.map(({path}) => path)
  const judged = new Set(report.adrs.map(({path}) => path))
  const unjudged = changed.filter(path => !judged.has(path))
  if (unjudged.length > 0)
    return Outcomes.cases.NotRun.make({
      reason: `The adr-critic's report has no entry for ${unjudged.join(', ')}, so nobody judged ${unjudged.length === 1 ? 'that file' : 'those files'}.`,
    })
  const others = [...findings.keys()]
    .filter(path => !changed.includes(path))
    .toSorted()
  const adrs = [...changed, ...others].map(path => ({
    path,
    findings: findings.get(path) ?? [],
  }))
  const blocks = adrs.some(({findings: found}) =>
    found.some(({severity}) => severity === 'blocking')
  )
  return blocks
    ? Outcomes.cases.Fail.make({adrs})
    : Outcomes.cases.Pass.make({adrs})
}

function bullet(finding: AdrFinding) {
  const severity = finding.severity === 'blocking' ? 'Blocking' : 'Note'
  return `- **${severity}** (${LABELS[finding.check]}): "${Markdown.plain(finding.quote)}". ${Markdown.plain(finding.requires)}`
}

function reportOf(adrs: readonly AdrEntry[]) {
  return adrs
    .map(({path, findings}) =>
      [
        `### ${Markdown.plain(path)}`,
        '',
        ...(findings.length === 0
          ? ['No findings.']
          : findings.map(finding => bullet(finding))),
      ].join('\n')
    )
    .join('\n\n')
}

function counts(adrs: readonly AdrEntry[]) {
  const all = adrs.flatMap(({findings}) => findings)
  const blocking = all.filter(({severity}) => severity === 'blocking').length
  return {blocking, notes: all.length - blocking, files: adrs.length}
}

function reasonOf(reason: string) {
  return Markdown.plain(Redact.text({text: reason, secrets: []}))
}

/**
 * The summary comment for the pull request, or none: a pass and a run with no
 * ADR change only edit a comment an earlier failure left, a skip says nothing,
 * and a failure and a review that did not complete create one.
 */
export function commentOf(input: CommentInput): Comment | undefined {
  const comment = fullCommentOf(input)
  if (comment === undefined || comment.body.length <= COMMENT_LIMIT)
    return comment
  return {
    ...comment,
    body: `${comment.body.slice(0, COMMENT_LIMIT)}\n\n${CUT}`,
  }
}

function fullCommentOf(input: CommentInput): Comment | undefined {
  const {outcome, head, runUrl} = input
  const commit = Markdown.code(head.slice(0, 7))
  return Match.valueTags(outcome, {
    NoChanges: () => ({
      body: `${HEADING}\n\nNo ADR changes to review as of ${commit}.`,
      create: false,
    }),
    Skipped: () => undefined,
    Pass: () => ({
      body: `${HEADING}\n\nPasses as of ${commit}.`,
      create: false,
    }),
    Fail: ({adrs}) => ({
      body: `${HEADING}\n\n${reportOf(adrs)}\n\n_Reviewed ${commit}._`,
      create: true,
    }),
    NotRun: ({reason}) => ({
      body: [
        HEADING,
        '',
        `:warning: **This review did not complete for ${commit}.**`,
        '',
        `Reason: ${reasonOf(reason)}`,
        ...(runUrl === undefined
          ? []
          : ['', `See [the workflow run](${runUrl}).`]),
      ].join('\n'),
      create: true,
    }),
  })
}

/** The report a run writes to its folder, with every finding, notes included. */
export function markdown(outcome: Outcome) {
  const lead = Match.valueTags(outcome, {
    NoChanges: () => 'No changes under `docs/adr`.',
    Skipped: ({reason}) => `Skipped: ${reasonOf(reason)}`,
    NotRun: ({reason}) => `Did not complete: ${reasonOf(reason)}`,
    Pass: ({adrs}) => `Passes, with ${plural(counts(adrs).notes, 'note')}.`,
    Fail: ({adrs}) =>
      `Fails on ${plural(counts(adrs).blocking, 'blocking finding')}.`,
  })
  const adrs =
    outcome._tag === 'Pass' || outcome._tag === 'Fail' ? outcome.adrs : []
  return [
    `# ADR review`,
    '',
    lead,
    ...(adrs.length === 0 ? [] : ['', reportOf(adrs)]),
    '',
  ].join('\n')
}

/** The line a run prints: its outcome, and its findings when it judged. */
export function summary(input: SummaryInput) {
  const {name, outcome} = input
  return Match.valueTags(outcome, {
    NoChanges: () => `${name}: no-changes, nothing under docs/adr changed.`,
    Skipped: ({reason}) => `${name}: skipped. ${reason}`,
    NotRun: ({reason}) => `${name}: not-run. ${reason}`,
    Pass: ({adrs}) => {
      const {notes, files} = counts(adrs)
      return `${name}: pass, ${plural(notes, 'note')} on ${plural(files, 'file')}.`
    },
    Fail: ({adrs}) => {
      const {blocking, notes, files} = counts(adrs)
      return `${name}: fail, ${plural(blocking, 'blocking finding')} and ${plural(notes, 'note')} on ${plural(files, 'file')}.`
    },
  })
}

/** Whether the outcome fails the required check: a failure, or no judgment. */
export function failsCheck(outcome: Outcome) {
  return outcome._tag === 'Fail' || outcome._tag === 'NotRun'
}
