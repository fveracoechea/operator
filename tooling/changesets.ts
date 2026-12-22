import {readdir} from 'node:fs/promises'
import {join} from 'node:path'

import {repoRoot} from './skill-tree.ts'

export const CHANGESET_DIR = join(repoRoot, '.changeset')

/** Files in `.changeset/` that describe a change, rather than configure one. */
export function isChangesetFile(fileName: string): boolean {
  return fileName.endsWith('.md') && fileName !== 'README.md'
}

/**
 * The unreleased changeset file names, sorted, where empty means nothing to
 * ship.
 *
 * @see tooling/README.md, section `changesets.ts`
 */
export async function pendingChangesets(): Promise<string[]> {
  const entries = await readdir(CHANGESET_DIR)
  return entries.filter(isChangesetFile).sort()
}

/** The version in the root manifest, which is the version to publish. */
export async function packageVersion(): Promise<string> {
  const manifest = await Bun.file(join(repoRoot, 'package.json')).json()

  if (typeof manifest.version !== 'string')
    throw new Error('package.json declares no version.')

  return manifest.version
}

/**
 * The body of one version's changelog entry for the GitHub Release notes, which
 * runs to the next `## <version>` heading that Changesets writes and is empty
 * when the version has no entry.
 */
export function changelogSection(changelog: string, version: string): string {
  const heading = `## ${version}`
  const start = changelog.indexOf(heading)
  if (start === -1) return ''

  const body = changelog.slice(start + heading.length)
  const end = body.indexOf('\n## ')

  return (end === -1 ? body : body.slice(0, end)).trim()
}
