import type {Finding} from './schemas.ts'

import {Console, Effect} from 'effect'

import {FindingsFound} from './errors.ts'

/** The findings of one run of one check, named as its Command is. */
export interface ReportInput {
  readonly check: string
  readonly findings: readonly Finding[]
}

function line(finding: Finding) {
  const where =
    finding.line === undefined || finding.line === 0
      ? finding.file
      : `${finding.file}:${finding.line}`
  return `${where}: ${finding.rule}: ${finding.message}\n`
}

function lines(findings: readonly Finding[]) {
  return findings.map(finding => line(finding)).join('')
}

/** A finding with no line comes first in its file, and a tie keeps its order. */
function sorted(findings: readonly Finding[]) {
  return findings.toSorted((a, b) => {
    const byFile = a.file.localeCompare(b.file)
    return byFile === 0 ? (a.line ?? 0) - (b.line ?? 0) : byFile
  })
}

function report(input: ReportInput) {
  const {check, findings} = input
  if (findings.length === 0) return `${check}: no findings.\n`
  const found = new FindingsFound({check, count: findings.length})
  return `${lines(findings)}\n${found.message}\n`
}

/**
 * Prints the report on stdout, and fails with `FindingsFound` on any finding,
 * so the Command exits 2.
 */
const conclude = Effect.fn('Check.conclude')(function* (input: ReportInput) {
  const {check, findings} = input
  yield* Console.log(report(input).slice(0, -1))
  return yield* findings.length === 0
    ? Effect.void
    : Effect.fail(new FindingsFound({check, count: findings.length}))
})

/**
 * What every check Policy shares: plain ASCII findings, one per line as
 * `file[:line]: rule: message`, in file order, and the Command's report that
 * ends in their count.
 */
export const Check = {lines, sorted, report, conclude}

export {FindingsFound} from './errors.ts'
export {Finding} from './schemas.ts'
