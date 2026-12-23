import {Effect, Option, Schema} from 'effect'

const RuleLevels = Schema.Record(Schema.String, Schema.Unknown)

const OFF_LEVELS = new Set(['off', 'allow', '0'])

/** A rule id as oxlint prints it: no `eslint/`, and `typescript/` for TS. */
function normalized(rule: string) {
  return rule
    .replace(/^eslint\//u, '')
    .replace(/^@typescript-eslint\//u, 'typescript/')
}

/**
 * The keys a rule can have in the printed config, since oxlint prints a
 * TypeScript rule that extends an eslint rule under the eslint name.
 */
function keysOf(rule: string) {
  const id = normalized(rule)
  return id.startsWith('typescript/')
    ? [id, id.slice('typescript/'.length)]
    : [id]
}

/**
 * The name an override compares on, since an override keeps the `typescript/`
 * prefix the top level drops.
 */
function baseName(rule: string) {
  return normalized(rule).replace(/^typescript\//u, '')
}

function isOnLevel(value: unknown) {
  const level: unknown = Array.isArray(value) ? value[0] : value
  if (typeof level === 'string' || typeof level === 'number')
    return !OFF_LEVELS.has(`${level}`)
  return level !== undefined
}

/** The fix every reason in `notEnforced` offers besides turning the rule on. */
const AS_PROSE = 'write the section as prose with no `Enforced by:` mark'

export const Override = Schema.Struct({
  files: Schema.Array(Schema.String),
  rules: RuleLevels,
})
export type Override = typeof Override.Type

/**
 * The rules a project turns on, with the override globs that turn each off and
 * why one is not enforced everywhere: built-in ones from `oxlint
 * --print-config`, which resolves `extends`, categories and presets, and JS
 * plugin rules, such as `operator/*`, from the top-level `rules` of the config
 * file.
 */
export class OxlintRules extends Schema.Class<
  OxlintRules,
  {readonly brand: unique symbol}
>('Oxlint.Rules')({
  config: Schema.String,
  printed: RuleLevels,
  own: RuleLevels,
  overrides: Schema.Array(Override),
}) {
  isOn(rule: string) {
    const keys = keysOf(rule)
    const printed = keys.find(key => Object.hasOwn(this.printed, key))
    if (printed !== undefined) return isOnLevel(this.printed[printed])
    const own = Object.entries(this.own).map(
      ([key, level]) => [normalized(key), level] as const
    )
    const found = keys.flatMap(key => own.filter(([id]) => id === key)).at(0)
    return found !== undefined && isOnLevel(found[1])
  }

  offFor(rule: string): readonly string[] {
    const base = baseName(rule)
    return this.overrides.flatMap(override =>
      Object.entries(override.rules).some(
        ([key, level]) => baseName(key) === base && !isOnLevel(level)
      )
        ? override.files
        : []
    )
  }

  notEnforced(rule: string): Option.Option<string> {
    if (!this.isOn(rule))
      return Option.some(
        `\`${rule}\` is not on in ${this.config}. Turn the rule on, or ${AS_PROSE}.`
      )
    const globs = this.offFor(rule)
    if (globs.length === 0) return Option.none()
    const files = globs.map(glob => `\`${glob}\``).join(', ')
    return Option.some(
      `An override in ${this.config} or one of its \`extends\` turns \`${rule}\` off for ${files}. Take the rule out of the override, or ${AS_PROSE}.`
    )
  }
}

/** The part of `oxlint --print-config` that says which rules are on where. */
export const PrintedConfig = Schema.Struct({
  rules: RuleLevels.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
  overrides: Schema.Array(
    Schema.Struct({
      files: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
      rules: RuleLevels.pipe(Schema.NullOr, Schema.optionalKey),
    })
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})

/** The field of `package.json` that names the oxlint version a person reviewed. */
export const REVIEWED_FIELD = 'reviewed-oxlint-version'

/** An oxlint release, such as `1.83.0`, as a lockfile or the registry names it. */
export const OxlintVersion = Schema.String.check(
  Schema.isPattern(/^\d+\.\d+\.\d+/u)
).pipe(Schema.brand('Oxlint.Version'))
export type OxlintVersion = typeof OxlintVersion.Type

/** The part of `package.json` that holds the reviewed version, if any. */
export const Manifest = Schema.Struct({
  [REVIEWED_FIELD]: Schema.optionalKey(Schema.Unknown),
})

/**
 * The part of `bun.lock` that pins oxlint, an entry whose first item is
 * `oxlint@<version>`.
 */
export const Lockfile = Schema.Struct({
  packages: Schema.Struct({
    oxlint: Schema.TupleWithRest(Schema.Tuple([Schema.String]), [
      Schema.Unknown,
    ]),
  }),
})

/**
 * The reviewed oxlint and the installed one, whose releases between a bump
 * review reads.
 */
export const VersionRange = Schema.Struct({
  reviewed: OxlintVersion,
  installed: OxlintVersion,
})
export type VersionRange = typeof VersionRange.Type

/** One `oxlint_v` release of oxc and the Markdown of its notes. */
export const ReleaseNotes = Schema.Struct({
  version: OxlintVersion,
  tag: Schema.String,
  notes: Schema.String,
})
export type ReleaseNotes = typeof ReleaseNotes.Type

/**
 * One release of the GitHub releases API, of which only the tag and notes
 * matter.
 */
export const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  body: Schema.NullOr(Schema.String),
})
export type GitHubRelease = typeof GitHubRelease.Type

export const RuleChange = Schema.Struct({
  rule: Schema.String.check(
    Schema.isPattern(/^(?:[a-z0-9_-]+\/)?[a-z0-9_-]+$/u)
  ).annotate({
    description:
      'The oxlint rule id in plugin/rule form, such as eslint/no-unused-vars or typescript/no-floating-promises. A bare id, such as no-unused-vars, reads as an eslint rule.',
  }),
  commit: Schema.String.annotate({
    description:
      'The short commit hash the notes print beside the line, copied exactly.',
  }),
  summary: Schema.String.annotate({
    description:
      'One plain sentence on what changed for a project that turns the rule on.',
  }),
})
export type RuleChange = typeof RuleChange.Type

/** What the oxlint-release-reader reads in the notes of one release. */
export const ReleaseReport = Schema.Struct({
  added: Schema.Array(RuleChange).annotate({description: 'New rules.'}),
  updated: Schema.Array(RuleChange).annotate({
    description:
      'Rules that changed what they report or accept: options, defaults, scope, category or autofix.',
  }),
  fixed: Schema.Array(RuleChange).annotate({
    description:
      'Rule bugs fixed: a false positive, a false negative, a crash, a wrong fix or a wrong message.',
  }),
  deprecated: Schema.Array(RuleChange).annotate({
    description: 'Rules deprecated, removed or renamed.',
  }),
})
export type ReleaseReport = typeof ReleaseReport.Type

/** One rule in a merged list, with every release that changed it. */
export const ChangedRule = Schema.Struct({
  rule: Schema.String,
  versions: Schema.Array(OxlintVersion),
  summaries: Schema.Array(Schema.String),
})
export type ChangedRule = typeof ChangedRule.Type

/**
 * The rule changes of every release in a range, merged into four lists, with
 * the count of entries dropped because their commit is not in the notes, and
 * the releases whose reader listed no rule change at all.
 */
export const RuleChangesReport = Schema.Struct({
  reviewed: OxlintVersion,
  installed: OxlintVersion,
  releases: Schema.Array(OxlintVersion),
  added: Schema.Array(ChangedRule),
  updated: Schema.Array(ChangedRule),
  fixed: Schema.Array(ChangedRule),
  deprecated: Schema.Array(ChangedRule),
  dropped: Schema.Int,
  unreported: OxlintVersion.pipe(Schema.Array, Schema.optionalKey),
})
export type RuleChangesReport = typeof RuleChangesReport.Type
