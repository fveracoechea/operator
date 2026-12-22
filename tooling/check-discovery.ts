// oxlint-disable no-console -- a script reports on the console

import type {FoundSkill} from './skill-tree.ts'

import {join} from 'node:path'

import {readSkillTree, repoRoot} from './skill-tree.ts'

const REPO = 'fveracoechea/operator'

/**
 * Outside the repo, so a change here that drops `--list` cannot write a
 * lockfile into the tree.
 */
const OUTSIDE_REPO = '/tmp'

/**
 * Pinned, not floating, because the CLI's discovery rules are a hard constraint
 * on this repo's layout, so an upstream change to them has to be a deliberate
 * bump here, seen in review.
 */
const CLI_VERSION = '1.5.23'

/**
 * A listed skill name, a lowercase slug alone on the line, so the character
 * class and the end anchor reject a description whatever it is indented by.
 */
const LISTED = /^\s*\u2502 {4}([a-z][a-z0-9-]*)\s*$/

/** The skill names the CLI reported, in the order it listed them. */
export function parseSkillNames(output: string): string[] {
  return Bun.stripANSI(output)
    .split('\n')
    .flatMap(line => {
      const match = LISTED.exec(line)
      return match ? [match[1]] : []
    })
}

/**
 * The problem with what the CLI found, or `undefined` when every skill the tree
 * publishes is reachable exactly once.
 */
export function checkDiscovered(
  found: readonly string[],
  published: readonly string[]
): string | undefined {
  if (found.length === 0)
    return (
      `The CLI listed no skills at all. Check, in order: that the ref exists on ` +
      `the remote, that the network reached GitHub, that the name parse below ` +
      `still matches the CLI output, and that the CLI version pinned here has ` +
      `not changed its listing format.`
    )

  const problems = published.flatMap(name => {
    const count = found.filter(listed => listed === name).length
    if (count === 1) return []

    return count === 0
      ? [
          `${name} is not listed, so a consumer cannot reach it. Check its directory sits no more than 3 levels below skills/, which is as deep as the walker goes (#15).`,
        ]
      : [
          `${name} was listed ${count} times. The pinned CLI de-duplicates on the frontmatter name before it lists anything, so it cannot report one twice: this means its behaviour changed. Check the version pinned in CLI_VERSION.`,
        ]
  })

  return problems.length > 0 ? problems.join(' ') : undefined
}

/**
 * The names the CLI is expected to list, one per skill in the tree: the
 * frontmatter `name`, or the directory name for a skill that declares none,
 * which only a hand run on a tree that fails `lint:skills` reaches.
 */
export function publishedNames(skills: readonly FoundSkill[]): string[] {
  return skills.map(skill => skill.name ?? skill.dirName)
}

/** Runs the real CLI against a pushed ref and returns its combined output. */
async function listRemoteSkills(ref: string): Promise<string> {
  const cli = Bun.spawn(
    ['bunx', `skills@${CLI_VERSION}`, 'add', `${REPO}#${ref}`, '--list'],
    {cwd: OUTSIDE_REPO, stdout: 'pipe', stderr: 'pipe'}
  )

  const [out, err] = await Promise.all([
    new Response(cli.stdout).text(),
    new Response(cli.stderr).text(),
  ])

  await cli.exited
  return `${out}\n${err}`
}

/**
 * Checks the pushed ref, reports, and returns the problem count.
 *
 * @see tooling/README.md, section `check-discovery.ts`
 */
export async function checkDiscovery(ref: string): Promise<number> {
  const published = publishedNames(
    await readSkillTree(join(repoRoot, 'skills'))
  )
  const output = await listRemoteSkills(ref)
  const problem = checkDiscovered(parseSkillNames(output), published)

  if (!problem) {
    console.log(
      `check:discovery passed. ${REPO}#${ref} offers all ${published.length} skills.`
    )
    return 0
  }

  console.error(`check:discovery failed for ${REPO}#${ref}:`)
  console.error(`  - ${problem}`)
  console.error(Bun.stripANSI(output))
  return 1
}

if (import.meta.main) {
  const [, , ref] = Bun.argv

  if (!ref) {
    console.error('Usage: bun run check:discovery <pushed-ref>')
    process.exit(1)
  }

  process.exit(await checkDiscovery(ref))
}
