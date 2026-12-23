import type {
  ChangedRule,
  OxlintVersion,
  ReleaseNotes,
  ReleaseReport,
  RuleChange,
  RuleChangesReport,
  VersionRange,
} from './schemas.ts'

import {Markdown} from '../../lib/markdown.ts'

/** One release's notes and what the oxlint-release-reader reported for it. */
export interface ReadRelease {
  readonly release: ReleaseNotes
  readonly report: ReleaseReport
}

export interface RenderInput {
  readonly range: VersionRange
  readonly read: readonly ReadRelease[]
}

type ListName = 'added' | 'updated' | 'fixed' | 'deprecated'

const LISTS: readonly ListName[] = ['added', 'updated', 'fixed', 'deprecated']

const HEADINGS: Readonly<Record<ListName, string>> = {
  added: 'Added',
  updated: 'Updated',
  fixed: 'Fixed',
  deprecated: 'Deprecated',
}

/** A short or full commit hash, which the notes print beside each line. */
const COMMIT = /^[0-9a-f]{7,40}$/iu

/**
 * An entry is kept only when its commit is a hash the notes print as a whole
 * word, so a made-up line never reaches the report.
 */
function cited(change: RuleChange, notes: string) {
  const commit = change.commit.trim()
  return (
    COMMIT.test(commit) &&
    new RegExp(String.raw`\b${commit}\b`, 'iu').test(notes)
  )
}

interface Entry {
  readonly list: ListName
  readonly version: OxlintVersion
  readonly change: RuleChange
}

/** A bare id is an eslint rule, as oxlint prints one, so both spellings merge. */
function idOf(rule: string) {
  return rule.includes('/') ? rule : `eslint/${rule}`
}

function merged(entries: readonly Entry[]): ChangedRule[] {
  const byRule = new Map<string, Entry[]>()
  for (const entry of entries)
    byRule.set(idOf(entry.change.rule), [
      ...(byRule.get(idOf(entry.change.rule)) ?? []),
      entry,
    ])
  return [...byRule.entries()]
    .map(([rule, changes]) => ({
      rule,
      versions: [...new Set(changes.map(({version}) => version))],
      summaries: changes.map(({change}) => change.summary.trim()),
    }))
    .toSorted((a, b) => a.rule.localeCompare(b.rule))
}

/**
 * Drops each entry whose commit is not in its release's notes, then merges
 * the releases into four lists with one line per rule.
 */
export function render(input: RenderInput): RuleChangesReport {
  const {range, read} = input
  const entries = read.flatMap(({release, report}) =>
    LISTS.flatMap(list =>
      report[list].map(change => ({
        list,
        version: release.version,
        change,
        kept: cited(change, release.notes),
      }))
    )
  )
  const kept = entries.filter(entry => entry.kept)
  function listOf(list: ListName) {
    return merged(kept.filter(entry => entry.list === list))
  }
  const unreported = read
    .filter(({report}) => LISTS.every(list => report[list].length === 0))
    .map(({release}) => release.version)
  return {
    ...range,
    releases: read.map(({release}) => release.version),
    added: listOf('added'),
    updated: listOf('updated'),
    fixed: listOf('fixed'),
    deprecated: listOf('deprecated'),
    dropped: entries.length - kept.length,
    ...(unreported.length === 0 ? {} : {unreported}),
  }
}

function line(changed: ChangedRule) {
  const rule = Markdown.code(Markdown.oneLine(changed.rule))
  const summaries = changed.summaries.map(summary => Markdown.plain(summary))
  return `- ${rule} (${changed.versions.join(', ')}): ${summaries.join(' ')}`
}

/**
 * The report as Markdown: four lists, then the versions they come from, or
 * one line when no release lies between the reviewed and the installed oxlint.
 */
export function markdown(report: RuleChangesReport) {
  const {reviewed, installed, releases, dropped} = report
  if (releases.length === 0)
    return `No oxlint release lies after the reviewed ${reviewed} and up to the installed ${installed}.`
  const sections = LISTS.map(list => {
    const lines = report[list].map(changed => line(changed))
    return [
      `#### ${HEADINGS[list]}`,
      '',
      ...(lines.length === 0 ? ['None.'] : lines),
    ].join('\n')
  })
  const drops =
    dropped === 0
      ? []
      : [
          `Dropped ${dropped} ${dropped === 1 ? 'entry' : 'entries'} whose commit is not in the release notes.`,
        ]
  const silent =
    report.unreported === undefined
      ? []
      : [
          `The reader listed no rule change for oxlint ${report.unreported.join(', ')}, so check those notes by hand.`,
        ]
  return [
    ...sections,
    ...drops,
    ...silent,
    `From oxlint ${releases.join(', ')}: the releases after the reviewed ${reviewed} and up to the installed ${installed}.`,
  ].join('\n\n')
}
