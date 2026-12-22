import {dirname, relative, resolve, sep} from 'node:path'

/**
 * A skill the walk found: `dir` is absolute, `path` is its `SKILL.md` relative
 * to the walked root with forward slashes, `dirName` is the directory's own
 * name, and `name` is the frontmatter `name` or `undefined` when the
 * frontmatter has none.
 */
export interface FoundSkill {
  dir: string
  path: string
  dirName: string
  name: string | undefined
}

/** The repo root, resolved from this file rather than from the caller's cwd. */
export const repoRoot = resolve(import.meta.dir, '..')

/**
 * The frontmatter `name` of a `SKILL.md`, read by hand because the frontmatter
 * floor is five flat string fields, so a YAML parser would be a dependency
 * bought for nothing.
 *
 * @see tooling/README.md, section `skill-tree.ts`
 */
export function parseFrontmatterName(source: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)
  if (!match) return undefined

  for (const line of match[1].split(/\r?\n/)) {
    const field = /^name:\s*(.+?)\s*$/.exec(line)
    if (field) return field[1].replaceAll(/^['"]|['"]$/g, '')
  }

  return undefined
}

/**
 * Every skill under `root`, sorted by path so a caller never depends on
 * `readdir` order.
 */
export async function readSkillTree(root: string): Promise<FoundSkill[]> {
  const glob = new Bun.Glob('**/SKILL.md')
  const files: string[] = await Array.fromAsync(
    glob.scan({cwd: root, absolute: true, onlyFiles: true})
  )
  files.sort()

  return Promise.all(
    files.map(async file => {
      const dir = dirname(file)
      return {
        dir,
        path: relative(root, file).replaceAll(sep, '/'),
        dirName: dir.split(sep).at(-1) ?? '',
        name: parseFrontmatterName(await Bun.file(file).text()),
      }
    })
  )
}
