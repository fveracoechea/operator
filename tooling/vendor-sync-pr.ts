// oxlint-disable no-console -- a script reports on the console

import type {VendorSource} from './vendor-sources.ts'

import {run, runOrThrow} from './run.ts'
import {vendorSources} from './vendor-sources.ts'

/** Reused and force-updated, so one run's findings replace the last run's. */
const BRANCH = 'vendor-sync/main'

const TITLE = 'chore(vendor): resync skills/vendor from the manifest'

/**
 * Fixed name, so a force-update replaces the changeset rather than stacking a
 * second one beside it. `check:changeset` reads it as an addition either way:
 * the branch is rebuilt from the tip of main, which never carries this file.
 */
const CHANGESET = '.changeset/vendor-tree-sync.md'

/** The only tree this job commits. `sync:skills` writes nothing outside it. */
const VENDOR_DIR = 'skills/vendor'

/**
 * A file at `skills/vendor/<slug>/LICENSE` is the attribution copy rather than
 * a skill directory, so it counts toward the slug and names no skill.
 */
const LICENSE = 'LICENSE'

/**
 * What one diff changes under a slug, where `skills` is the sorted skill
 * directory names it touches and `files` counts every changed file, the
 * attribution copy included.
 */
export interface SlugChange {
  slug: string
  skills: string[]
  files: number
}

/**
 * The changed vendor tree, grouped by slug, from `git diff --name-status`,
 * whose last field is the path also on a rename, without
 * `skills/vendor/README.md`, the generated index that carries no slug.
 */
export function parseNameStatus(output: string): SlugChange[] {
  const bySlug = new Map<string, {skills: Set<string>; files: number}>()

  for (const line of output.split('\n')) {
    if (!line.trim()) continue

    const path = line.split('\t').at(-1) ?? ''
    const [top, vendor, slug, child] = path.split('/')
    if (top !== 'skills' || vendor !== 'vendor' || !slug || !child) continue

    const entry = bySlug.get(slug) ?? {skills: new Set<string>(), files: 0}
    entry.files += 1
    if (child !== LICENSE) entry.skills.add(child)
    bySlug.set(slug, entry)
  }

  return [...bySlug]
    .map(([slug, {skills, files}]) => ({
      slug,
      skills: [...skills].sort(),
      files,
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug))
}

/** `<repo> at <ref>` for a slug, or the slug alone when the manifest lost it. */
function sourceLabel(slug: string, sources: readonly VendorSource[]): string {
  const source = sources.find(entry => entry.slug === slug)
  return source
    ? `\`${source.repo}\` at \`${source.ref}\``
    : 'no manifest entry'
}

/** One line per source that moved, for both the body and the changeset. */
function sourceLines(
  changes: SlugChange[],
  sources: readonly VendorSource[]
): string[] {
  return changes.map(change => {
    const skills =
      change.skills.length > 0 ? `: ${change.skills.join(', ')}` : ''
    const files = `${change.files} ${change.files === 1 ? 'file' : 'files'}`
    return `- **${change.slug}** - ${sourceLabel(change.slug, sources)}, ${files}${skills}`
  })
}

/**
 * The run a pull request body names, whose `trigger` is `schedule` or
 * `workflow_dispatch`.
 */
export interface RunContext {
  trigger: string
  actor: string
  runUrl: string
}

export function changesetFile(
  changes: SlugChange[],
  sources: readonly VendorSource[] = vendorSources
): string {
  const slugs = changes.map(change => change.slug).join(', ')

  return [
    '---',
    "'@fveracoechea/operator': patch",
    '---',
    '',
    `\`skills/vendor\` resynced from the manifest: ${slugs}.`,
    '',
    ...sourceLines(changes, sources),
    '',
  ].join('\n')
}

/**
 * `sources` is injectable so a test can pin the refs it asserts on, because
 * reading the live manifest would make every ref bump fail the test.
 */
export function pullRequestBody(
  changes: SlugChange[],
  context: RunContext,
  sources: readonly VendorSource[] = vendorSources
): string {
  return [
    `Opened by the \`Vendor sync\` job, ${context.trigger} by \`${context.actor}\`: ${context.runUrl}`,
    '',
    '`sync:skills` regenerates `skills/vendor/**` from `tooling/vendor-sources.ts`. These sources differ from what the manifest names:',
    '',
    ...sourceLines(changes, sources),
    '',
    'A ref like `main` moves on its own, so a diff under one is upstream drift. A version ref moves only when someone edits the manifest, so a diff under one is the bump that edit asked for.',
    '',
    `This branch is rebuilt from the tip of \`main\` and force-updated on every run, so it always carries the current difference. A review thread on an earlier push can point at a diff that no longer exists.`,
  ].join('\n')
}

function closingComment(context: RunContext): string {
  return `\`skills/vendor\` now matches what \`tooling/vendor-sources.ts\` names, so this pull request no longer describes a difference: ${context.runUrl}

Closing it keeps the state readable - no open pull request from this job, plus a green last run, means the tree matches the manifest. A later run opens a new one if it drifts again.`
}

/** The open pull request from this branch, or undefined when none is open. */
async function openPullRequest(): Promise<string | undefined> {
  const number = await runOrThrow([
    'gh',
    'pr',
    'list',
    '--head',
    BRANCH,
    '--state',
    'open',
    '--json',
    'number',
    '--jq',
    '.[].number',
  ])

  return number || undefined
}

/**
 * Commits the regenerated tree onto the sync branch and force-pushes it as
 * `github-actions[bot]`, because both of main's pull-request rules carry
 * `require_extra_approval_for_unattributed_changes`, so a commit by an author
 * that maps to no GitHub account needs a second approval.
 */
async function pushSyncBranch(changes: SlugChange[]): Promise<void> {
  await runOrThrow(['git', 'config', 'user.name', 'github-actions[bot]'])
  await runOrThrow([
    'git',
    'config',
    'user.email',
    '41898282+github-actions[bot]@users.noreply.github.com',
  ])

  await runOrThrow(['git', 'checkout', '-B', BRANCH])
  await runOrThrow(['git', 'add', '--all', VENDOR_DIR, CHANGESET])
  await runOrThrow([
    'git',
    'commit',
    '-m',
    `${TITLE} (${changes.map(change => change.slug).join(', ')})`,
  ])
  await runOrThrow(['git', 'push', '--force', 'origin', BRANCH])
}

async function openOrUpdatePullRequest(
  changes: SlugChange[],
  context: RunContext
): Promise<void> {
  const body = pullRequestBody(changes, context)
  const existing = await openPullRequest()

  if (existing) {
    await runOrThrow(['gh', 'pr', 'edit', existing, '--body', body])
    console.log(`Updated the open vendor sync pull request #${existing}.`)
    return
  }

  const url = await runOrThrow([
    'gh',
    'pr',
    'create',
    '--head',
    BRANCH,
    '--base',
    'main',
    '--title',
    TITLE,
    '--body',
    body,
  ])

  console.log(`Opened a vendor sync pull request: ${url}`)
}

/** Closes the open pull request once the tree stops differing from the manifest. */
async function closeStalePullRequest(context: RunContext): Promise<void> {
  const existing = await openPullRequest()

  if (!existing) {
    console.log(
      '`skills/vendor` matches the manifest and no pull request is open. Nothing to do.'
    )
    return
  }

  await runOrThrow([
    'gh',
    'pr',
    'close',
    existing,
    '--comment',
    closingComment(context),
    '--delete-branch',
  ])
  console.log(
    `Closed #${existing}: the tree it described now matches the manifest.`
  )
}

function runContext(): RunContext {
  return {
    trigger: process.env.TRIGGER ?? 'run',
    actor: process.env.ACTOR ?? 'unknown',
    runUrl: process.env.RUN_URL ?? 'the run log',
  }
}

/**
 * Opens, force-updates or closes the one vendor sync pull request, and returns
 * the process exit code.
 *
 * @see tooling/README.md, section `vendor-sync-pr.ts`
 */
export async function vendorSyncPullRequest(): Promise<number> {
  const {stdout} = await run(['git', 'diff', '--name-status', '--', VENDOR_DIR])
  const untracked = await runOrThrow([
    'git',
    'ls-files',
    '--others',
    '--exclude-standard',
    '--',
    VENDOR_DIR,
  ])

  const changes = parseNameStatus(
    [stdout, ...untracked.split('\n').map(path => `A\t${path}`)].join('\n')
  )

  if (changes.length === 0) {
    await closeStalePullRequest(runContext())
    return 0
  }

  console.log(
    `${changes.length} source(s) differ from the manifest: ${changes
      .map(change => change.slug)
      .join(', ')}`
  )

  await Bun.write(CHANGESET, changesetFile(changes))
  await pushSyncBranch(changes)
  await openOrUpdatePullRequest(changes, runContext())
  return 0
}

if (import.meta.main) process.exit(await vendorSyncPullRequest())
