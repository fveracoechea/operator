// oxlint-disable no-console -- a script reports on the console

import {minimatch} from 'minimatch'
import {join} from 'node:path'

/**
 * Released on top of what `files` ships, because the skills CLI reads every
 * file under `skills/` from the tag while `files` ships only each `SKILL.md`
 * (ADR-0009).
 */
const SKILLS = 'skills/'

/**
 * One `files` entry as a glob: `src`, `./src` and `src/` all name the folder
 * and everything under it.
 */
function entryMatches(entry: string, path: string) {
  const glob = entry.replace(/^\.\//, '').replace(/\/$/, '')
  return (
    minimatch(path, glob, {dot: true}) ||
    minimatch(path, `${glob}/**`, {dot: true})
  )
}

/**
 * True when `files` ships `path`: the last entry that matches it decides, and a
 * negated entry excludes.
 */
function shippedByFiles(files: readonly string[], path: string) {
  return files.reduce((shipped, entry) => {
    const negated = entry.startsWith('!')
    const glob = negated ? entry.slice(1) : entry
    return entryMatches(glob, path) ? !negated : shipped
  }, false)
}

/**
 * Files under `.changeset/` that are not changesets. `config.json` is not
 * markdown, so only the README needs naming.
 */
const NOT_A_CHANGESET = new Set(['.changeset/README.md'])

/**
 * The released files this diff touches, given `package.json` `files`, in the
 * order of the diff.
 */
export function releasedFiles(
  changedPaths: readonly string[],
  files: readonly string[]
): string[] {
  return changedPaths.filter(
    path => path.startsWith(SKILLS) || shippedByFiles(files, path)
  )
}

/** Changeset files the diff adds, in the order of the diff. */
export function addedChangesets(changedPaths: readonly string[]): string[] {
  return changedPaths.filter(
    path =>
      path.startsWith('.changeset/') &&
      path.endsWith('.md') &&
      !NOT_A_CHANGESET.has(path)
  )
}

/**
 * The problem with this diff, or `undefined` when it is sound: a diff that
 * reaches no consumer project needs no changeset, and a changeset with no
 * released change is allowed.
 */
export function checkDiff(
  changedPaths: readonly string[],
  files: readonly string[]
): string | undefined {
  const released = releasedFiles(changedPaths, files)

  if (released.length === 0) return undefined
  if (addedChangesets(changedPaths).length > 0) return undefined

  return (
    `This diff changes what a consumer project receives (${released.join(', ')}) and adds no changeset, ` +
    `so merging it would release nothing. Run \`bun run changeset\` and commit the file it writes.`
  )
}

/**
 * The paths `base` differs from `HEAD` on, using the merge base, with a rename
 * split into a deletion and an addition so a released file moved away counts,
 * and with no deleted changeset, since only an added one releases.
 */
async function changedPathsSince(base: string): Promise<string[]> {
  const diff = Bun.spawn(
    ['git', 'diff', '--name-status', '--no-renames', `${base}...HEAD`],
    {stdout: 'pipe', stderr: 'pipe'}
  )

  const [out, err, code] = await Promise.all([
    new Response(diff.stdout).text(),
    new Response(diff.stderr).text(),
    diff.exited,
  ])

  if (code !== 0)
    throw new Error(`git diff against ${base} failed: ${err.trim()}`)

  const entries = out
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => {
      const [status = '', path = ''] = line.split('\t')
      return {status, path}
    })
  return entries
    .filter(
      entry => entry.status !== 'D' || !entry.path.startsWith('.changeset/')
    )
    .map(entry => entry.path)
}

/** The `files` entries of the `package.json` in the working directory. */
async function packageFiles(): Promise<string[]> {
  const manifest: {files?: string[]} = await Bun.file('package.json').json()
  return manifest.files ?? []
}

/**
 * The ref to diff against, with the `origin/` prefix on a pull request, where
 * the runner sets `GITHUB_BASE_REF` to the target branch name and the checkout
 * has it as a remote ref only.
 */
function baseRef(argv: string[]): string {
  const [, , explicit] = argv
  if (explicit) return explicit

  const prBase = process.env.GITHUB_BASE_REF
  return prBase ? `origin/${prBase}` : 'main'
}

/**
 * Reads the diff of the repo in the working directory, reports, and returns the
 * problem count.
 *
 * @see tooling/README.md, section `check-changeset.ts`
 */
export async function checkChangeset(argv: string[]): Promise<number> {
  const base = baseRef(argv)
  const [changed, files] = await Promise.all([
    changedPathsSince(base),
    packageFiles(),
  ])
  const problem = checkDiff(changed, files)
  const released = releasedFiles(changed, files)

  if (!problem) {
    console.log(
      `check:changeset passed against ${base}. ` +
        (released.length > 0
          ? `${released.length} released file(s), ${addedChangesets(changed).length} changeset(s).`
          : `Nothing a consumer project receives changed, so no changeset is needed.`)
    )
    return 0
  }

  console.error(`check:changeset failed against ${base}:`)
  console.error(`  - ${problem}`)
  console.error(`See ${join('.changeset', 'README.md')}.`)
  return 1
}

if (import.meta.main) process.exit(await checkChangeset(Bun.argv))
