// oxlint-disable no-console -- a script reports on the console

import {packageVersion, pendingChangesets} from './changesets.ts'
import {run, runOrThrow} from './run.ts'

const BRANCH = 'changeset-release/main'
const TITLE = 'chore(release): version packages'

const BODY = `This pull request was opened by the \`Version Packages\` job, and it is rebuilt from scratch on every push to \`main\`.

Merging it publishes \`@fveracoechea/operator\` at the version below and cuts the matching \`v<semver>\` tag. Closing it holds the release; the changesets stay pending and the next push reopens it.

Operator releases once, on one tag, so this covers the CLI and the skills together. The \`v<semver>\` it cuts is the ref a consumer project pins (ADR 0011).`

/**
 * Commits the versioned tree onto the release branch and force-pushes it, with
 * the app token on the push and github-actions[bot] as the commit's author,
 * since no ruleset covers `changeset-release/main`.
 */
async function pushReleaseBranch(version: string): Promise<void> {
  await runOrThrow(['git', 'config', 'user.name', 'github-actions[bot]'])
  await runOrThrow([
    'git',
    'config',
    'user.email',
    '41898282+github-actions[bot]@users.noreply.github.com',
  ])

  await runOrThrow(['git', 'checkout', '-B', BRANCH])
  await runOrThrow(['git', 'add', '--all'])
  await runOrThrow(['git', 'commit', '-m', `${TITLE} (v${version})`])
  await runOrThrow(['git', 'push', '--force', 'origin', BRANCH])
}

/** Opens the release pull request, or leaves the open one to the force-push. */
async function openOrUpdatePullRequest(version: string): Promise<void> {
  const existing = await runOrThrow([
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

  if (existing) {
    await runOrThrow([
      'gh',
      'pr',
      'edit',
      existing,
      '--title',
      `${TITLE} (v${version})`,
    ])
    console.log(
      `Retitled the open release pull request #${existing} to v${version}.`
    )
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
    `${TITLE} (v${version})`,
    '--body',
    BODY,
  ])

  console.log(`Opened the release pull request for v${version}: ${url}`)
}

/**
 * Opens or refreshes the release pull request when `changeset version` changes
 * the tree, and returns the process exit code.
 *
 * @see tooling/README.md, section `release-pr.ts`
 */
export async function releasePullRequest(): Promise<number> {
  const pending = await pendingChangesets()

  if (pending.length === 0) {
    console.log(
      'No pending changesets, so there is nothing to version. ' +
        'A push that changes no CLI file is expected to reach here (ADR 0005).'
    )
    return 0
  }

  console.log(
    `Versioning ${pending.length} pending changeset(s): ${pending.join(', ')}`
  )
  await runOrThrow(['bunx', 'changeset', 'version'])

  const dirty = await run(['git', 'status', '--porcelain'])

  if (!dirty.stdout) {
    console.error(
      '`changeset version` applied nothing, and left the tree clean.'
    )
    console.error(
      'The pending changesets name a package this repo does not hold.'
    )
    return 1
  }

  const version = await packageVersion()
  await pushReleaseBranch(version)
  await openOrUpdatePullRequest(version)
  return 0
}

if (import.meta.main) process.exit(await releasePullRequest())
