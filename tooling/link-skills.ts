// oxlint-disable no-console -- a script reports on the console

import {mkdir, rm, symlink} from 'node:fs/promises'
import {join, relative, sep} from 'node:path'

import {Skills} from '../src/modules/skills/main.ts'
import {readSkillTree, repoRoot} from './skill-tree.ts'

/**
 * Replaces each agent directory with one relative link per skill.
 *
 * @see tooling/README.md, section `link-skills.ts`
 */
async function main() {
  const skillsRoot = join(repoRoot, 'skills')
  const skills = await readSkillTree(skillsRoot)

  await Promise.all(
    Skills.agentDirectories.map(async agentDir => {
      const dir = join(repoRoot, agentDir)
      await rm(dir, {recursive: true, force: true})
      await mkdir(dir, {recursive: true})

      await Promise.all(
        skills.map(skill =>
          symlink(
            relative(dir, skill.dir).replaceAll(sep, '/'),
            join(dir, skill.dirName),
            'dir'
          )
        )
      )
      console.log(`${agentDir}: ${skills.length} links`)
    })
  )
}

if (import.meta.main)
  await main().catch((error: unknown) => {
    console.error(`link:skills failed. ${(error as Error).message}`)
    process.exit(1)
  })
