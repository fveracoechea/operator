import type {AdrChanges} from './schemas.ts'

import {PackageRoot} from '../../lib/package-root.ts'
import {Redact} from '../../lib/redact.ts'
import {CriticReport} from './schemas.ts'

/** The adr-critic's agent id, the name of its file in `opencode/agents/`. */
export const CRITIC = 'adr-critic'

/**
 * The installed operator's `adr` skill, whose files the adr-critic reads beside
 * loading it, never a copy the project synced.
 */
const SKILL_FOLDER = `${PackageRoot.path}/skills/tooling/adr`

export interface CriticSessionInput {
  readonly workspace: string
  readonly changes: AdrChanges
}

export interface RedactedInput {
  readonly report: CriticReport
  readonly secrets: readonly string[]
}

export interface RedactedReasonInput {
  readonly reason: string
  readonly secrets: readonly string[]
}

/**
 * One adr-critic session in the workspace, which names the changed files and
 * the inputs the workspace holds.
 */
export function criticSession(input: CriticSessionInput) {
  const {workspace, changes} = input
  return {
    agent: CRITIC,
    report: CriticReport,
    cwd: workspace,
    reads: [SKILL_FOLDER],
    prompt: [
      'Review the ADRs this change touches. These files changed under `docs/adr`:',
      '',
      ...changes.changes.map(({status, path}) => `- ${status} ${path}`),
      '',
      '`inputs/changed-files.txt` lists them as `<status>\\t<path>`, and `inputs/adr.diff` holds their diff against the base.',
      "`docs/adr/` holds the change's version of every ADR, so read each changed ADR in full there.",
    ].join('\n'),
  }
}

/** The report with every secret and credential gone from its text. */
export function redacted(input: RedactedInput): CriticReport {
  const {report, secrets} = input
  function clean(text: string) {
    return Redact.text({text, secrets})
  }
  return {
    adrs: report.adrs.map(({path, findings}) => ({
      path: clean(path),
      findings: findings.map(finding => ({
        ...finding,
        quote: clean(finding.quote),
        requires: clean(finding.requires),
      })),
    })),
  }
}

/** Why the adr-critic did not judge, with every secret and credential gone. */
export function redactedReason(input: RedactedReasonInput) {
  const {reason, secrets} = input
  return Redact.text({text: reason, secrets})
}
