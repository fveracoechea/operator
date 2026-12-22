// oxlint-disable no-console -- a script reports on the console

import {join} from 'node:path'

import {
  changelogSection,
  packageVersion,
  pendingChangesets,
} from './changesets.ts'
import {run, runInherit, runOrThrow} from './run.ts'
import {repoRoot} from './skill-tree.ts'

/** True when the tag already exists on the remote or locally. */
async function tagExists(tag: string): Promise<boolean> {
  const remote = await run(['git', 'ls-remote', '--tags', 'origin', tag])
  if (remote.code === 0 && remote.stdout) return true

  const local = await run([
    'git',
    'rev-parse',
    '-q',
    '--verify',
    `refs/tags/${tag}`,
  ])
  return local.code === 0
}

/**
 * Publishes the package through `bun publish`, because the manifest's
 * devEngines guard fails every npm command in this directory, and throws when
 * the registry rejects it.
 */
async function publish(dryRun: boolean): Promise<void> {
  const code = await runInherit(
    dryRun ? ['bun', 'publish', '--dry-run'] : ['bun', 'publish']
  )

  if (code !== 0) throw new Error(`bun publish exited ${code}.`)
}

/** Cuts the immutable tag and the GitHub Release that carries the notes. */
async function tagAndRelease(version: string): Promise<void> {
  const tag = `v${version}`

  await runOrThrow(['git', 'config', 'user.name', 'github-actions[bot]'])
  await runOrThrow([
    'git',
    'config',
    'user.email',
    '41898282+github-actions[bot]@users.noreply.github.com',
  ])
  await runOrThrow(['git', 'tag', '-a', tag, '-m', tag])
  await runOrThrow(['git', 'push', 'origin', tag])

  const changelog = Bun.file(join(repoRoot, 'CHANGELOG.md'))
  const notes = (await changelog.exists())
    ? changelogSection(await changelog.text(), version)
    : ''

  await runOrThrow([
    'gh',
    'release',
    'create',
    tag,
    '--title',
    tag,
    '--notes',
    notes || `\`@fveracoechea/operator@${version}\` is on GitHub Packages.`,
  ])

  console.log(`Published @fveracoechea/operator@${version} and cut ${tag}.`)
}

/**
 * Publishes the version the manifest holds and then cuts its tag and GitHub
 * Release, holding while a changeset is pending or the tag exists, and returns
 * the process exit code.
 *
 * @see tooling/README.md, section `release-package.ts`
 */
export async function releasePackage(): Promise<number> {
  const dryRun = Boolean(process.env.DRY_RUN)
  const version = await packageVersion()
  const pending = await pendingChangesets()

  if (dryRun) {
    console.log(
      `Dry run at version ${version}, ${pending.length} pending changeset(s).`
    )
    await publish(true)
    return 0
  }

  if (pending.length > 0) {
    console.log(
      `Holding: ${pending.length} pending changeset(s) mean the release pull request is still open.`
    )
    return 0
  }

  const tag = `v${version}`

  if (await tagExists(tag)) {
    console.log(
      `Holding: ${tag} already exists, so ${version} is already released.`
    )
    return 0
  }

  await publish(false)
  await tagAndRelease(version)
  return 0
}

if (import.meta.main) process.exit(await releasePackage())
