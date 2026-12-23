// oxlint-disable no-console -- a script reports on the console

import type {VendorSource} from './vendor-sources.ts'

import {Effect, Result} from 'effect'
import {cp, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join, relative, sep} from 'node:path'

import {lintSkills, lintSkillsLayer} from './lint-skills.ts'
import {repoRoot} from './skill-tree.ts'
import {vendorSources} from './vendor-sources.ts'

/** A human passes this after recording a vendor-to-authored transition. */
const ALLOW_REMOVAL_FLAG = '--allow-removal'

const GENERATED_START = '<!-- sync:skills start -->'
const GENERATED_END = '<!-- sync:skills end -->'

/**
 * A skill inside the temp clone, where `dir` is absolute and `upstreamPath` is
 * relative to the clone root with forward slashes.
 */
interface UpstreamSkill {
  name: string
  dir: string
  upstreamPath: string
}

async function run(command: string[], cwd: string) {
  const proc = Bun.spawn(command, {cwd, stdout: 'pipe', stderr: 'pipe'})
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return {stdout, stderr, code}
}

async function cloneSource(source: VendorSource, into: string) {
  const url = `https://github.com/${source.repo}.git`
  const {stderr, code} = await run(
    ['git', 'clone', '--depth', '1', '--branch', source.ref, url, into],
    tmpdir()
  )
  if (code !== 0)
    throw new Error(
      `git clone of ${source.repo}#${source.ref} failed:\n${stderr.trim()}`
    )
}

/** The allowlisted skills, with every guard in section 7 of #20 applied. */
async function selectSkills(
  source: VendorSource,
  clone: string
): Promise<UpstreamSkill[]> {
  const publishedRoot = join(clone, source.pathPrefix ?? '')
  const glob = new Bun.Glob('**/SKILL.md')
  const files: string[] = await Array.fromAsync(
    glob.scan({cwd: publishedRoot, absolute: true, onlyFiles: true})
  )
  files.sort()

  const published = new Map<string, UpstreamSkill>()
  for (const file of files) {
    const dir = dirname(file)
    const name = dir.split(sep).at(-1) ?? ''
    const upstreamPath = relative(clone, dir).replaceAll(sep, '/')
    const clash = published.get(name)
    if (clash)
      throw new Error(
        `${source.repo}#${source.ref} publishes "${name}" twice: ${clash.upstreamPath} and ${upstreamPath}.`
      )
    published.set(name, {name, dir, upstreamPath})
  }

  const missing = source.skills.filter(name => !published.has(name))
  if (missing.length > 0)
    throw new Error(
      `${source.repo}#${source.ref} no longer publishes: ${missing.join(', ')}. ` +
        `An allowlist entry that matches nothing upstream is a broken input. ` +
        `Read the upstream change, then fix the allowlist or the ref.`
    )

  const selected = source.skills
    .map(name => published.get(name))
    .filter((skill): skill is UpstreamSkill => skill !== undefined)

  const retired = selected.filter(skill =>
    source.forbiddenPathPrefixes?.some(prefix =>
      `${skill.upstreamPath}/`.startsWith(prefix)
    )
  )
  if (retired.length > 0)
    throw new Error(
      `${source.repo}#${source.ref} moved allowlisted skills into a forbidden path: ` +
        retired.map(skill => skill.upstreamPath).join(', ')
    )

  const plugins = await Promise.all(
    selected.map(async skill =>
      (await Bun.file(
        join(skill.dir, '.claude-plugin', 'plugin.json')
      ).exists())
        ? skill.upstreamPath
        : undefined
    )
  )
  const asPlugin = plugins.filter(path => path !== undefined)
  if (asPlugin.length > 0)
    throw new Error(
      `These folders carry .claude-plugin/plugin.json, so they are plugins rather than plain ` +
        `skills, and claude-code does read their agents/ directory: ${asPlugin.join(', ')}. ` +
        `A human reads the upstream change before this syncs again.`
    )

  if (!source.internal) {
    const licensePath = source.licensePath ?? 'LICENSE'
    if (!(await Bun.file(join(clone, licensePath)).exists()))
      throw new Error(
        `${source.repo}#${source.ref} has no ${licensePath}. A source we cannot attribute is a decision for a human.`
      )
  }

  return selected
}

/**
 * The skill names the last commit holds under this slug, because a name that
 * was vendored and is not now reads to every consumer as deleted upstream, so
 * it is a declared breaking change rather than a silent one.
 */
async function previousVendorNames(slug: string): Promise<string[]> {
  const {stdout, code} = await run(
    ['git', 'ls-tree', '-d', '--name-only', 'HEAD', `skills/vendor/${slug}/`],
    repoRoot
  )
  if (code !== 0) return []
  return stdout
    .split('\n')
    .filter(Boolean)
    .map(path => path.split('/').at(-1) ?? '')
}

async function assertNoSilentRemoval(
  source: VendorSource,
  allowRemoval: boolean
) {
  const removed = (await previousVendorNames(source.slug)).filter(
    name => !source.skills.includes(name)
  )
  if (removed.length === 0 || allowRemoval) return

  throw new Error(
    `These skills are vendored on the last commit and are not in the allowlist now: ${removed.join(', ')}. ` +
      `A consumer reads that as "deleted upstream", and in CI the prune is a no-op, so their copy ` +
      `silently stops updating. Record the transition in a changeset, then re-run with ${ALLOW_REMOVAL_FLAG}.`
  )
}

/** Wholesale replace: the only version where a stale file cannot survive a run. */
async function replaceVendorTree(
  source: VendorSource,
  clone: string,
  selected: UpstreamSkill[]
) {
  const dest = join(repoRoot, 'skills', 'vendor', source.slug)
  await rm(dest, {recursive: true, force: true})
  await mkdir(dest, {recursive: true})

  await Promise.all([
    ...selected.map(async skill => {
      await rm(join(skill.dir, 'agents'), {recursive: true, force: true})
      await cp(skill.dir, join(dest, skill.name), {recursive: true})
    }),
    ...(source.internal
      ? []
      : [
          cp(
            join(clone, source.licensePath ?? 'LICENSE'),
            join(dest, 'LICENSE')
          ),
        ]),
  ])
}

async function syncSource(source: VendorSource, allowRemoval: boolean) {
  await assertNoSilentRemoval(source, allowRemoval)

  const clone = await mkdtemp(join(tmpdir(), `operator-vendor-${source.slug}-`))
  try {
    await cloneSource(source, clone)
    const selected = await selectSkills(source, clone)
    await replaceVendorTree(source, clone, selected)
    console.log(
      `${source.slug}: ${selected.length} skills from ${source.repo}#${source.ref}`
    )
  } finally {
    await rm(clone, {recursive: true, force: true})
  }
}

/**
 * The generated block of `skills/vendor/README.md`, which carries the pinned
 * refs and no run date because a timestamp would make every run a diff.
 */
function generatedReadmeBlock(sources: VendorSource[]): string {
  const sections = sources.map(source =>
    [
      `### \`${source.slug}/\``,
      '',
      `Source: [\`${source.repo}\`](https://github.com/${source.repo}) at \`${source.ref}\`.`,
      source.internal
        ? 'Licence: none shipped. One of our own repos, so there is no third party to attribute.'
        : `Licence: [\`${source.slug}/LICENSE\`](${source.slug}/LICENSE).`,
      '',
      `${source.skills.length} ${source.skills.length === 1 ? 'skill' : 'skills'}:`,
      '',
      ...source.skills.map(name => `- \`${name}\``),
    ].join('\n')
  )

  return [GENERATED_START, '', ...sections, '', GENERATED_END].join('\n')
}

async function writeReadmeBlock(sources: VendorSource[]) {
  const path = join(repoRoot, 'skills', 'vendor', 'README.md')
  const current = await Bun.file(path).text()
  const start = current.indexOf(GENERATED_START)
  const end = current.indexOf(GENERATED_END)

  if (start === -1 || end === -1)
    throw new Error(
      `skills/vendor/README.md has lost its ${GENERATED_START} / ${GENERATED_END} markers.`
    )

  await Bun.write(
    path,
    current.slice(0, start) +
      generatedReadmeBlock(sources) +
      current.slice(end + GENERATED_END.length)
  )
}

/**
 * Regenerates each vendor tree from its pinned source, rewrites the generated
 * README block and runs the skills lint.
 *
 * @see tooling/README.md, section `sync-skills.ts`
 */
const sync = Effect.gen(function* () {
  const allowRemoval = process.argv.includes(ALLOW_REMOVAL_FLAG)

  const lock = yield* Effect.promise(async () =>
    Bun.file(join(repoRoot, 'skills-lock.json')).exists()
  )
  if (lock)
    return yield* Effect.fail(
      new Error(
        'skills-lock.json exists at the repo root. While it names our skills, ' +
          '`skills add fveracoechea/operator` reports "No skills found". Find what wrote it, then delete it.'
      )
    )

  const results = yield* Effect.forEach(
    vendorSources,
    source =>
      Effect.tryPromise({
        try: async () => syncSource(source, allowRemoval),
        catch: (error: unknown) => error,
      }).pipe(Effect.result),
    {concurrency: 'unbounded'}
  )
  const failures = results.filter(Result.isFailure)

  if (failures.length > 0) {
    for (const failure of failures) console.error(`\n${failure.failure}`)
    return yield* Effect.fail(
      new Error(`${failures.length} of ${results.length} sources failed.`)
    )
  }

  yield* Effect.promise(async () => writeReadmeBlock(vendorSources))
  if ((yield* lintSkills) !== 0)
    return yield* Effect.fail(new Error('lint:skills failed.'))
})

if (import.meta.main)
  await Effect.runPromise(sync.pipe(Effect.provide(lintSkillsLayer))).catch(
    (error: unknown) => {
      console.error(`\nsync:skills failed. ${(error as Error).message}`)
      process.exit(1)
    }
  )
