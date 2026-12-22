// oxlint-disable no-console -- a script reports on the console

import type {Opinion} from '../src/modules/skills/main.ts'
import type {SkillFile} from './hardcoded-runner.ts'
import type {TopicEntry} from './reviewer-opinions.ts'
import type {FoundSkill} from './skill-tree.ts'
import type {VendorSource} from './vendor-sources.ts'

import {Effect, Layer, Option} from 'effect'
import {join, relative, sep} from 'node:path'

import {Oxlint} from '../src/modules/oxlint/main.ts'
import {ProjectRoot} from '../src/modules/project/main.ts'
import {Skills} from '../src/modules/skills/main.ts'
import {checkHardcodedRunners} from './hardcoded-runner.ts'
import {
  ownedAnchors,
  readReviewerOpinions,
  topicsOf,
} from './reviewer-opinions.ts'
import {readSkillTree, repoRoot} from './skill-tree.ts'
import {vendorSources} from './vendor-sources.ts'

const VENDOR_PATH_SHAPE = /^vendor\/[^/]+\/[^/]+\/SKILL\.md$/

/**
 * Single Home: no two skills share a name, after lower-casing, anywhere under
 * `skills/`.
 */
function checkSingleHome(skills: FoundSkill[]): string[] {
  const byLowerName = new Map<string, string[]>()

  for (const skill of skills) {
    const key = (skill.name ?? skill.dirName).toLowerCase()
    byLowerName.set(key, [...(byLowerName.get(key) ?? []), skill.path])
  }

  return [...byLowerName]
    .filter(([, paths]) => paths.length > 1)
    .map(
      ([key, paths]) =>
        `Two skills share the name "${key}" after lower-casing: ${paths.join(', ')}. ` +
        `Every skill has exactly one home under skills/.`
    )
}

/**
 * Opencode requires it, and the CLI names the install directory from `name`
 * (#17).
 */
function checkNameMatchesDirectory(skills: FoundSkill[]): string[] {
  return skills
    .filter(skill => skill.name !== skill.dirName)
    .map(
      skill =>
        `${skill.path} declares name "${skill.name ?? '(missing)'}" in a directory named ` +
        `"${skill.dirName}". The two must be the same string.`
    )
}

/**
 * `vendor/<slug>/<name>/SKILL.md` is at exactly the depth-3 ceiling the CLI
 * walks (#15).
 */
function checkVendorDepth(skills: FoundSkill[]): string[] {
  return skills
    .filter(
      skill =>
        skill.path.startsWith('vendor/') && !VENDOR_PATH_SHAPE.test(skill.path)
    )
    .map(
      skill =>
        `${skill.path} is not at vendor/<slug>/<name>/SKILL.md. ` +
        `A deeper path is invisible to the skills CLI, with no warning.`
    )
}

/** The vendor tree holds the allowlist, and nothing else. */
function checkVendorMatchesAllowlist(
  skills: FoundSkill[],
  sources: VendorSource[]
): string[] {
  return sources.flatMap(source => {
    const prefix = `vendor/${source.slug}/`
    const found = new Set(
      skills
        .filter(skill => skill.path.startsWith(prefix))
        .map(skill => skill.dirName)
    )
    const allowed = new Set(source.skills)

    const missing = [...allowed].filter(name => !found.has(name)).sort()
    const extra = [...found].filter(name => !allowed.has(name)).sort()
    const problems: string[] = []

    if (missing.length > 0)
      problems.push(
        `skills/vendor/${source.slug}/ is missing allowlisted skills: ${missing.join(', ')}. Run bun run sync:skills.`
      )
    if (extra.length > 0)
      problems.push(
        `skills/vendor/${source.slug}/ holds skills that are not in its allowlist: ${extra.join(', ')}.`
      )

    return problems
  })
}

/** Every problem in the tree, each naming the offending paths. */
export function checkSkillTree(
  skills: FoundSkill[],
  sources: VendorSource[]
): string[] {
  return [
    ...checkSingleHome(skills),
    ...checkNameMatchesDirectory(skills),
    ...checkVendorDepth(skills),
    ...checkVendorMatchesAllowlist(skills, sources),
  ]
}

/** Every file of every skill a consumer receives, authored and vendored alike. */
async function readSkillFiles(
  root: string,
  skills: FoundSkill[]
): Promise<SkillFile[]> {
  const glob = new Bun.Glob('**/*')

  const perSkill = await Promise.all(
    skills.map(async skill => {
      const files = await Array.fromAsync(
        glob.scan({cwd: skill.dir, absolute: true, onlyFiles: true})
      )
      files.sort()
      return Promise.all(
        files.map(async file => ({
          path: relative(root, file).replaceAll(sep, '/'),
          skill: skill.dirName,
          text: await Bun.file(file).text(),
        }))
      )
    })
  )

  return perSkill.flat()
}

/**
 * Each `only` anchor that names no reviewed opinion of its topic, and each
 * reviewed opinion that no reviewer of its topic owns, where a topic that no
 * reviewer reads needs no owner.
 */
export function ownershipProblems(
  topics: Record<string, readonly Opinion[]>,
  reviewers: Record<string, readonly TopicEntry[]>
) {
  return Object.entries(topics).flatMap(([topic, all]) => {
    const readers = Object.entries(reviewers).filter(([, m]) =>
      topicsOf(m).includes(topic)
    )
    if (readers.length === 0) return []
    const opinions = all.filter(o => o.enforcedBy === undefined)
    const anchors = new Set(opinions.map(o => o.anchor))
    const owned = readers.map(([, m]) => ownedAnchors(m, topic))
    return [
      ...readers.flatMap(([reviewer, m]) =>
        (ownedAnchors(m, topic) ?? [])
          .filter(a => !anchors.has(a))
          .map(
            a =>
              `${reviewer} owns ${a} in ${topic}, which names no opinion there.`
          )
      ),
      ...opinions
        .filter(o => !owned.some(only => only?.includes(o.anchor) ?? true))
        .map(
          o =>
            `"${o.heading}" in ${topic} has no reviewer that owns it. Name it on the \`engineering-opinions\` line of the agent file of a reviewer that reads ${topic}.`
        ),
    ]
  })
}

/**
 * Why lint does not enforce a rule everywhere, from the oxlint config that
 * operator ships, or why that config could not be read.
 */
const enforcement = Effect.gen(function* () {
  const oxlint = yield* Oxlint
  return yield* oxlint.rules({root: ProjectRoot.make(repoRoot)}).pipe(
    Effect.map(
      rules => (rule: string) => Option.getOrUndefined(rules.notEnforced(rule))
    ),
    Effect.catch(error =>
      Effect.succeed(
        (rule: string) =>
          `Could not read the oxlint config to check \`${rule}\`: ${error.message}`
      )
    )
  )
})

/**
 * The review form of every opinion topic, checked against the oxlint config
 * that operator ships, and the reviewer that owns each opinion.
 */
const opinionTopicProblems = Effect.gen(function* () {
  const skills = yield* Skills
  const topics = yield* skills.opinionTopics
  if (topics.length === 0) return []
  const notEnforced = yield* enforcement
  const checked = yield* Effect.forEach(topics, topic =>
    Effect.gen(function* () {
      const {opinions} = yield* skills.topicFile({text: topic.text})
      const form = yield* skills.opinionProblems({text: topic.text})
      const enforced = opinions.flatMap(opinion => {
        const reason =
          opinion.enforcedBy === undefined
            ? undefined
            : notEnforced(opinion.enforcedBy)
        return reason === undefined
          ? []
          : [{line: opinion.line, message: reason}]
      })
      const problems = [...enforced, ...form]
        .toSorted((a, b) => a.line - b.line)
        .map(problem => `${topic.path}:${problem.line}: ${problem.message}`)
      return {name: topic.name, opinions, problems}
    })
  )
  return [
    ...checked.flatMap(topic => topic.problems),
    ...ownershipProblems(
      Object.fromEntries(checked.map(topic => [topic.name, topic.opinions])),
      yield* Effect.promise(readReviewerOpinions)
    ),
  ]
})

/**
 * Reads the repo's own tree, reports, and returns the problem count.
 *
 * @see tooling/README.md, section `lint-skills.ts`
 */
export const lintSkills = Effect.gen(function* () {
  const root = join(repoRoot, 'skills')
  const skills = yield* Effect.promise(async () => readSkillTree(root))
  const files = yield* Effect.promise(async () => readSkillFiles(root, skills))
  const problems = [
    ...checkSkillTree(skills, vendorSources),
    ...checkHardcodedRunners(
      files,
      vendorSources.flatMap(source => source.runnerExemptions ?? [])
    ),
    ...(yield* opinionTopicProblems),
  ]

  if (problems.length === 0) {
    console.log(`lint:skills passed. ${skills.length} skills under skills/.`)
    return 0
  }

  console.error(`lint:skills found ${problems.length} problem(s):`)
  for (const problem of problems) console.error(`  - ${problem}`)
  return problems.length
})

/**
 * The module Layers that `lintSkills` reads operator's skills and oxlint config
 * through.
 */
export const lintSkillsLayer = Layer.mergeAll(Skills.layer, Oxlint.layer)

if (import.meta.main) {
  const count = await Effect.runPromise(
    lintSkills.pipe(Effect.provide(lintSkillsLayer))
  )
  process.exit(count === 0 ? 0 : 1)
}
