import {readFileSync} from 'node:fs'
import {join, resolve} from 'node:path'

/**
 * The operator checkout, the tree a consumer gets when it calls operator at
 * `@main`.
 */
export const ROOT = resolve(import.meta.dir, '../..')

export type Tree = Record<string, unknown>

export function isTree(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function treeOf(value: unknown): Tree {
  return isTree(value) ? value : {}
}

export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function at(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (node, key) => (isTree(node) ? node[key] : undefined),
    value
  )
}

export function readYaml(path: string): Tree {
  return treeOf(Bun.YAML.parse(readFileSync(join(ROOT, path), 'utf8')))
}

/** Every GitHub workflow and every action file in operator, as repo paths. */
export function githubFiles() {
  return [
    ...new Bun.Glob('.github/workflows/*.{yml,yaml}').scanSync({
      cwd: ROOT,
      dot: true,
    }),
    ...new Bun.Glob('.github/actions/**/action.{yml,yaml}').scanSync({
      cwd: ROOT,
      dot: true,
    }),
  ].sort()
}
