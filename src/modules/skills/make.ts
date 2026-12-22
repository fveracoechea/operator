import type {ProjectRoot} from '../project/main.ts'
import type {SkillsShape} from './main.ts'
import type {OpinionTopic} from './schemas.ts'

import {Effect} from 'effect'

import {Files} from '../../lib/files.ts'
import {PackageFolder} from './settings.ts'
import {TopicFiles} from './topic-files.ts'

export interface InstalledInput {
  readonly root: ProjectRoot
  readonly name: string
}

/** The directories in a project that receive installed skills, one per agent. */
export const AGENT_DIRECTORIES = ['.claude/skills', '.agents/skills'] as const

/** The Categories of operator's skills that a Consumer Project syncs. */
export const SYNCED_CATEGORIES = ['tooling', 'frontend'] as const

const OPINIONS = 'skills/tooling/engineering-opinions'

interface PackagedInput {
  readonly folder: string
  readonly pattern: string
}

/**
 * The packaged files a pattern matches, where none is a defect, since operator
 * always ships its skills and an empty answer would read as nothing to check.
 */
const packaged = Effect.fnUntraced(function* (input: PackagedInput) {
  const {folder, pattern} = input
  const cwd = `${yield* PackageFolder}/${folder}`
  const files = yield* Files.glob({cwd, pattern})
  if (files.length === 0)
    return yield* Effect.die(
      new Error(
        `operator's packaged skills are missing: no ${pattern} under ${cwd}`
      )
    )
  return files
})

const synced = Effect.gen(function* () {
  const files = yield* packaged({
    folder: 'skills',
    pattern: `{${SYNCED_CATEGORIES.join(',')}}/*/SKILL.md`,
  })
  return files.map(file => file.split('/')[1] ?? '').toSorted()
})

const opinionTopics = Effect.gen(function* () {
  const root = yield* PackageFolder
  const files = yield* packaged({folder: OPINIONS, pattern: '*.md'})
  return yield* Effect.forEach(
    files.filter(file => file !== 'SKILL.md'),
    file =>
      Files.readText(`${root}/${OPINIONS}/${file}`).pipe(
        Effect.flatMap(Effect.fromOption),
        Effect.orDie,
        Effect.map((text): OpinionTopic => ({
          name: file.replace(/\.md$/u, ''),
          path: `${OPINIONS}/${file}`,
          text,
        }))
      ),
    {concurrency: 'unbounded'}
  )
})

export const make = Effect.sync(() => {
  const installed = Effect.fn('Skills.installed')(function* (
    input: InstalledInput
  ) {
    const {root, name} = input
    const found = yield* Effect.forEach(
      AGENT_DIRECTORIES,
      directory => Files.exists(`${root}/${directory}/${name}/SKILL.md`),
      {concurrency: 'unbounded'}
    )
    return found.includes(true)
  })

  return {
    ...TopicFiles,
    synced,
    opinionTopics,
    installed,
  } satisfies SkillsShape
})
