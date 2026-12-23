import type {ProjectRoot} from '../project/main.ts'
import type {OxlintVersion} from './schemas.ts'

import {Console, Effect} from 'effect'

import {FallingBehind, UnreviewedBump} from './errors.ts'
import {Versions} from './versions.ts'

export interface DriftInput {
  readonly root: ProjectRoot
  readonly minorThreshold: number
  readonly latest?: OxlintVersion | undefined
}

interface Compared {
  readonly installed: OxlintVersion
  readonly reviewed: string
  readonly latest: OxlintVersion
  readonly minorThreshold: number
}

interface Release {
  readonly major: number
  readonly minor: number
}

const FAIL_HEADING = '## oxlint rule drift detected'
const WARN_HEADING = '## oxlint is falling behind'

function release(version: OxlintVersion): Release {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return {major, minor}
}

function failures(compared: Compared) {
  const {installed, reviewed} = compared
  return installed === reviewed
    ? []
    : [
        `**Installed oxlint (\`${installed}\`) does not match the reviewed version (\`${reviewed}\`).** Review the rule changes, then set \`reviewed-oxlint-version\` in package.json to \`${installed}\`.`,
      ]
}

/**
 * A major behind always warns, and minors only within the same major, because
 * the fix is a bump on its own pull request.
 */
function warnings(compared: Compared) {
  const {installed, latest, minorThreshold} = compared
  const now = release(installed)
  const next = release(latest)
  const versions = `Installed \`${installed}\`, latest published \`${latest}\`.`
  if (next.major > now.major)
    return [`**oxlint is a major version behind.** ${versions}`]
  const behind = next.minor - now.minor
  return next.major === now.major && behind >= minorThreshold
    ? [
        `**oxlint is ${behind} minor versions behind** (threshold is ${minorThreshold}). ${versions}`,
      ]
    : []
}

function section(heading: string, bullets: readonly string[]) {
  return bullets.length === 0
    ? []
    : [heading, '', ...bullets.map(bullet => `- ${bullet}`)]
}

/**
 * Prints the drift report, plain ASCII Markdown with failures before warnings,
 * and fails with `UnreviewedBump` or `FallingBehind` so the Command's exit
 * code, never the report, tells the `oxlint-drift` action the outcome.
 */
const drift = Effect.fn('Oxlint.drift')(function* (input: DriftInput) {
  const {root, minorThreshold} = input
  const reviewed = yield* Versions.reviewed(root)
  const installed = yield* Versions.installed(root)
  const latest = input.latest ?? (yield* Versions.latest)
  const compared = {installed, reviewed, latest, minorThreshold}
  const failed = failures(compared)
  const warned = warnings(compared)
  if (failed.length === 0 && warned.length === 0)
    return yield* Console.log(
      `oxlint is in sync: installed ${installed}, reviewed ${reviewed}, latest ${latest}.`
    )
  const sections = [
    section(FAIL_HEADING, failed),
    section(WARN_HEADING, warned),
  ]
  yield* Console.log(
    sections
      .filter(lines => lines.length > 0)
      .map(lines => lines.join('\n'))
      .join('\n\n')
  )
  return yield* failed.length > 0
    ? Effect.fail(new UnreviewedBump({installed, reviewed}))
    : Effect.fail(new FallingBehind({installed, latest}))
})

/** The drift check, as an operation of `Oxlint`. */
export const Drift = {drift}
