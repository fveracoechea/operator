import type {Finding} from '../check/main.ts'
import type {Owners, ProjectLayout} from '../lint-rules/main.ts'

import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'
import {LintRules} from '../lint-rules/main.ts'
import {contains, nameOf, parentOf} from './module-tree.ts'

export interface CycleInput {
  readonly root: string
  readonly layout: ProjectLayout
  readonly files: readonly string[]
  readonly owners: Owners
}

/** One import from a file of one folder into a sibling folder. */
interface Edge {
  readonly from: string
  readonly to: string
  readonly file: string
  readonly line: number
  readonly specifier: string
}

interface Import {
  readonly specifier: string
  readonly line: number
}

interface SourceInput {
  readonly file: string
  readonly text: string
}

/**
 * Type-only imports read as value imports, since a type import is a
 * dependency too and Bun's scanner drops it.
 */
function withTypeImportsAsValues(text: string) {
  return text
    .replaceAll(/\b(import|export)\s+type(?=\s*[{*])/gu, '$1')
    .replaceAll(/\bimport\s+type\s+(?=[\w$]+\s+from\b)/gu, 'import ')
    .replaceAll(/([{,]\s*)type\s+(?=[\w$]+\s*(?:[,}]|as\b))/gu, '$1')
}

function lineOf(text: string, specifier: string) {
  const at = [`'${specifier}'`, `"${specifier}"`]
    .map(quoted => text.indexOf(quoted))
    .find(index => index !== -1)
  return at === undefined ? 1 : text.slice(0, at).split('\n').length
}

/**
 * Every module specifier a file imports, static, dynamic or required, type
 * imports included, through Bun's scanner, so strings and comments never
 * count, or undefined for a file the scanner cannot parse.
 */
function importsOf(input: SourceInput): Import[] | undefined {
  const {file, text} = input
  const scanner = new Bun.Transpiler({
    loader: file.endsWith('x') ? 'tsx' : 'ts',
  })
  let scanned: readonly {readonly path: string}[]
  try {
    scanned = scanner.scanImports(withTypeImportsAsValues(text))
  } catch {
    return undefined
  }
  return [...new Set(scanned.map(item => item.path))].map(specifier => ({
    specifier,
    line: lineOf(text, specifier),
  }))
}

/** The top-level module of a file below a module root. */
function moduleOf(root: string, file: string) {
  const [name = ''] = file.slice(root.length + 1).split('/')
  return `${root}/${name}`
}

/**
 * The two folders an import joins: the top-level modules of two module roots,
 * or, in one root, the first folders below the deepest folder that holds both
 * files, or none when one file's folder holds the other, as a parent and its
 * sub-module.
 */
function siblingsOf(input: CycleInput, file: string, target: string) {
  const {moduleRoots} = input.layout
  const root = moduleRoots.find(candidate => contains(candidate, file))
  const other = moduleRoots.find(candidate => contains(candidate, target))
  if (root === undefined || other === undefined) return undefined
  if (root !== other)
    return {from: moduleOf(root, file), to: moduleOf(other, target)}
  const from = parentOf(file).slice(root.length).split('/')
  const to = parentOf(target).slice(root.length).split('/')
  let shared = 0
  while (shared < from.length && from[shared] === to[shared]) shared += 1
  if (shared === from.length || shared === to.length) return undefined
  return {
    from: `${root}${from.slice(0, shared + 1).join('/')}`,
    to: `${root}${to.slice(0, shared + 1).join('/')}`,
  }
}

/** The index files a folder import, such as `'../b'`, reaches. */
function indexesOf(resolved: string) {
  const folder = resolved.replace(/\.[cm]?[jt]sx?$/u, '')
  return [`${folder}/index.ts`, `${folder}/index.tsx`]
}

const edgesOf = Effect.fnUntraced(function* (input: CycleInput) {
  const {layout, files, owners} = input
  const known = new Set(files)
  const code = files.filter(
    file =>
      LintRules.layout.isProductionFile(nameOf(file)) &&
      LintRules.layout.ownerOf(file, owners) !== undefined
  )
  const owned = new Set(code)
  const found = yield* Effect.forEach(
    code,
    Effect.fnUntraced(function* (file) {
      const text = yield* Files.readText(file)
      if (Option.isNone(text)) return {edges: [], unparsed: []}
      const imports = importsOf({file, text: text.value})
      if (imports === undefined)
        return {
          edges: [],
          unparsed: layout.exclusions.some(folder => contains(folder, file))
            ? []
            : [file],
        }
      const edges = imports.flatMap(({specifier, line}): Edge[] => {
        const resolved = LintRules.layout.resolveImport({
          layout,
          importer: file,
          specifier,
          isFile: path => known.has(path),
        })
        if (resolved === undefined) return []
        const target = [resolved, ...indexesOf(resolved)].find(path =>
          owned.has(path)
        )
        if (target === undefined) return []
        const pair = siblingsOf(input, file, target)
        return pair === undefined ? [] : [{...pair, file, line, specifier}]
      })
      return {edges, unparsed: []}
    }),
    {concurrency: 'unbounded'}
  )
  return {
    edges: found.flatMap(item => item.edges),
    unparsed: found.flatMap(item => item.unparsed),
  }
})

/** Strongly connected groups of two or more folders, by Tarjan's algorithm. */
function cyclicGroups(next: ReadonlyMap<string, readonly string[]>) {
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const groups: string[][] = []
  function visit(node: string) {
    index.set(node, index.size)
    low.set(node, index.get(node) ?? 0)
    stack.push(node)
    onStack.add(node)
    for (const target of next.get(node) ?? []) {
      if (!index.has(target)) visit(target)
      if (onStack.has(target))
        low.set(
          node,
          Math.min(
            low.get(node) ?? 0,
            low.get(target) ?? 0,
            index.get(target) ?? 0
          )
        )
    }
    if (low.get(node) !== index.get(node)) return
    const group: string[] = []
    let member: string | undefined
    do {
      member = stack.pop()
      if (member !== undefined) {
        onStack.delete(member)
        group.push(member)
      }
    } while (member !== undefined && member !== node)
    if (group.length > 1) groups.push(group)
  }
  for (const node of [...next.keys()].toSorted())
    if (!index.has(node)) visit(node)
  return groups
}

/** The shortest way round a group, from its first folder back to it. */
function cycleThrough(
  group: readonly string[],
  next: ReadonlyMap<string, readonly string[]>
) {
  const members = new Set(group)
  const [start = ''] = group.toSorted()
  const previous = new Map<string, string>()
  const queue = [start]
  for (const node of queue)
    for (const target of next.get(node) ?? []) {
      if (!members.has(target) || previous.has(target)) continue
      previous.set(target, node)
      if (target === start) break
      queue.push(target)
    }
  const back: string[] = []
  for (
    let node = previous.get(start);
    node !== undefined && node !== start;
    node = previous.get(node)
  )
    back.unshift(node)
  return [start, ...back]
}

function listed(items: readonly string[]) {
  if (items.length <= 2) return items.join(' and ')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`
}

/**
 * `module-cycle` for each group of modules, or of sibling sub-modules, that
 * import each other, naming one import on each edge of the cycle, and for each
 * file whose imports could not be read.
 */
export const cycleFindings = Effect.fnUntraced(function* (input: CycleInput) {
  const {root} = input
  const {edges, unparsed} = yield* edgesOf(input)
  const first = new Map<string, Edge>()
  for (const edge of edges.toSorted((a, b) =>
    a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file)
  )) {
    const key = `${edge.from}\n${edge.to}`
    if (!first.has(key)) first.set(key, edge)
  }
  const next = new Map<string, string[]>()
  for (const edge of first.values())
    next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to])
  function relative(path: string) {
    return Files.relative({root, path})
  }
  const unread = unparsed.map((file): Finding => ({
    file: relative(file),
    rule: 'module-cycle',
    message:
      'Bun cannot parse this file, so its imports are missing from the module graph and a cycle through it goes unreported. Fix the syntax error.',
  }))
  const cycles = cyclicGroups(next).map((group): Finding => {
    const folders = cycleThrough(group, next)
    const steps = folders.flatMap(from => {
      const to = folders[(folders.indexOf(from) + 1) % folders.length] ?? from
      const edge = first.get(`${from}\n${to}`)
      return edge === undefined ? [] : [edge]
    })
    const [head] = steps
    const names = listed(folders.map(folder => `\`${relative(folder)}\``))
    const imports = listed(
      steps.map(
        step => `\`${relative(step.file)}\` imports \`${step.specifier}\``
      )
    )
    return {
      file: relative(head?.file ?? folders[0] ?? root),
      ...(head === undefined ? {} : {line: head.line}),
      rule: 'module-cycle',
      message: `${names} import each other: ${imports}. Move what they share into one of them, or into a module they all import, so imports point one way. See the deep-modules skill, \`module-shape.md\`.`,
    }
  })
  return [...cycles, ...unread]
})
