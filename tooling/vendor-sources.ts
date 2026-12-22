// The vendor manifest. Hand-edited, and the only place that says which
// upstream skills operator re-publishes.
//
// TypeScript rather than JSON so a typo is a type error, so each entry can
// carry a comment saying why we vendor it, and so the file can never be
// mistaken for a CLI artifact (#20).

import type {RunnerExemption} from './hardcoded-runner.ts'

export interface VendorSource {
  /**
   * The directory name at level 2 under `skills/vendor/`.
   *
   * A single segment, never `owner/repo`: `skills/vendor/<slug>/<name>/` is at
   * exactly the depth-3 ceiling the skills CLI walks, and a fourth level is
   * invisible with no warning (#15).
   */
  slug: string

  /** `owner/repo` on GitHub. */
  repo: string

  /**
   * The tag or branch to clone. No commit SHA is addressable (#16).
   *
   * A tag holds the idempotency promise: same ref plus same allowlist gives a
   * byte-identical tree. A branch tracks a moving tip and gives that up.
   */
  ref: string

  /**
   * The skill directory names to vendor from this source.
   *
   * A name that upstream does not publish fails the run. A name appears in
   * exactly one source's allowlist, so the manifest, and never `readdir`
   * order, resolves a name across sources.
   */
  skills: string[]

  /**
   * Upstream path prefixes that an allowlisted skill must not resolve inside.
   *
   * Upstream can keep a name and move the directory into a retirement path.
   * Without this the sync would vendor a retired skill with no signal.
   */
  forbiddenPathPrefixes?: string[]

  /**
   * The subtree this source publishes from, relative to the clone root.
   *
   * Defaults to the whole clone. A plugin monorepo needs it, or the
   * duplicate-name guard fails the run on collisions between plugins we do not
   * vendor.
   */
  pathPrefix?: string

  /** The licence to ship beside the tree, relative to the clone root. */
  licensePath?: string

  /**
   * Whether this source is a Terzo repo rather than an upstream.
   *
   * An internal source ships no licence beside its tree and is not held to
   * having one. The requirement exists so operator cannot re-publish
   * third-party prose it has no right to or cannot attribute; a Terzo repo
   * vendored into a Terzo repo has no third party, so there is nothing to
   * attribute and no file to carry.
   *
   * It changes nothing else. An internal source is still pinned, still
   * allowlisted by name, and still fails the run if it stops publishing one.
   */
  internal?: boolean

  /**
   * Hard-coded runner commands in this source's skills that `lint:skills`
   * tolerates, each with the reason.
   *
   * Upstream text cannot be edited here, so this is the one place to accept a
   * line. Each entry names the skill and the exact command the lint reports; a
   * ref bump that changes the line fails the run again, and an entry that
   * matches nothing fails it too.
   */
  runnerExemptions?: RunnerExemption[]
}

export const vendorSources: VendorSource[] = [
  {
    slug: 'mattpocock',
    repo: 'mattpocock/skills',
    ref: 'v1.3.1',
    forbiddenPathPrefixes: ['skills/deprecated/'],
    skills: [
      'ask-matt',
      'code-review',
      'codebase-design',
      'diagnosing-bugs',
      'domain-modeling',
      'grill-me',
      'grill-with-docs',
      'grilling',
      'handoff',
      'implement',
      'improve-codebase-architecture',
      'pr',
      'prototype',
      'research',
      'setup-matt-pocock-skills',
      // Upstream keeps this one in `skills/in-progress/`, which the rest of
      // this allowlist avoids. It is here because the team already uses it and
      // it is upstream prose: authoring a copy would have claimed it as ours
      // and left it with no licence beside it. The cost is accepted and named:
      // upstream may change or drop an in-progress skill, and either way this
      // run fails loudly rather than drifting.
      'setup-ts-deep-modules',
      'tdd',
      'teach',
      'to-questionnaire',
      'to-spec',
      'to-tickets',
      'triage',
      'wait-what',
      'wayfinder',
      'wizard',
      'writing-for-agents',
    ],
    runnerExemptions: [
      {
        skill: 'prototype',
        command: 'pnpm <name>',
        reason:
          "One of three example task runners in a list that also names python and bun; the agent picks the project's own.",
      },
      {
        skill: 'prototype',
        command: 'bun <path>',
        reason:
          "The same list of example task runners as `pnpm <name>`; the agent picks the project's own.",
      },
      {
        skill: 'setup-ts-deep-modules',
        command: 'npm run',
        reason:
          "Sits inside the skill's own lockfile detection rule, listed beside pnpm, yarn and bunx as the npm branch.",
      },
    ],
  },
  {
    slug: 'mystique',
    repo: 'terzo-ai/mystique',
    // Mystique authors this skill and releases it on its own tag: a skill edit
    // there is titled `docs(skills):`, which its releaseRules entry makes a
    // patch, so the tag both exists and carries the prose.
    //
    // Hand-edited. Nothing bumps this yet (#113): mystique cuts the tag and
    // stops, so a release only reaches consumers when someone raises this ref,
    // and `Vendor sync` then carries the bytes.
    ref: 'v2.40.0',
    pathPrefix: 'skills/',
    internal: true,
    skills: ['mystique'],
  },
  {
    slug: 'pstack',
    repo: 'cursor/plugins',
    // A branch, because this repo publishes no tags at all. The accepted cost
    // is the idempotency promise: the same manifest can produce different bytes
    // on a later run.
    ref: 'main',
    pathPrefix: 'pstack/skills/',
    licensePath: 'pstack/LICENSE',
    // `typescript-best-practices` is deliberately absent: it opens by pointing
    // at two pstack principle skills we do not vendor.
    skills: ['unslop'],
  },
]
