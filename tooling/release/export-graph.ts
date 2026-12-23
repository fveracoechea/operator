import {Effect, Option} from 'effect'
import {dirname, join, normalize} from 'node:path'

import {Files} from '../../src/lib/files.ts'

const MODULE = '**/*.{ts,tsx,js,mjs}'

const MODULE_PATH = /\.(?:ts|tsx|js|mjs)$/u

/** A bin's shebang line, which Bun's import scanner cannot parse. */
const SHEBANG = /^#!.*/u

const transpiler = new Bun.Transpiler({loader: 'tsx'})

export interface ExportGraphInput {
  readonly out: string
  readonly exports: Readonly<Record<string, string>>
}

/**
 * The modules the exports reach, the packages they import, and each module
 * outside them that imports a package.
 */
export interface ExportGraph {
  readonly modules: ReadonlySet<string>
  readonly packages: ReadonlySet<string>
  readonly unexportedImports: readonly string[]
}

interface ImportsInput {
  readonly out: string
  readonly path: string
}

function isRelative(specifier: string) {
  return specifier.startsWith('./') || specifier.startsWith('../')
}

/** The package a bare specifier names, `@scope/name` or `name`. */
function packageOf(specifier: string) {
  const segments = specifier.startsWith('@') ? 2 : 1
  return specifier.split('/').slice(0, segments).join('/')
}

const importsOf = Effect.fnUntraced(function* (input: ImportsInput) {
  const {out, path} = input
  const text = yield* Files.readText(join(out, path))
  if (Option.isNone(text) || !MODULE_PATH.test(path))
    return {modules: [], packages: []}
  const specifiers = transpiler
    .scanImports(text.value.replace(SHEBANG, ''))
    .map(found => found.path)
  return {
    modules: specifiers
      .filter(isRelative)
      .map(specifier => normalize(join(dirname(path), specifier))),
    packages: specifiers
      .filter(specifier => !isRelative(specifier) && !specifier.includes(':'))
      .map(packageOf),
  }
})

/**
 * The graph JSR walks from the exports, through static and literal dynamic
 * imports, to build its npm tarball.
 *
 * @see tooling/README.md, section `release/`
 */
const read = Effect.fnUntraced(function* (input: ExportGraphInput) {
  const {out, exports} = input
  const modules = new Set<string>()
  const packages = new Set<string>()
  let pending = Object.values(exports).map(path => normalize(path))
  while (pending.length > 0) {
    const fresh = pending.filter(path => !modules.has(path))
    for (const path of fresh) modules.add(path)
    const found = yield* Effect.forEach(fresh, path => importsOf({out, path}))
    for (const name of found.flatMap(each => each.packages)) packages.add(name)
    pending = found.flatMap(each => each.modules)
  }
  const all = yield* Files.glob({cwd: out, pattern: MODULE})
  const outside = yield* Effect.forEach(
    all.filter(path => !modules.has(path)),
    path =>
      Effect.map(importsOf({out, path}), found =>
        found.packages.length > 0 ? [path] : []
      )
  )
  return {
    modules,
    packages,
    unexportedImports: outside.flat(),
  } satisfies ExportGraph
})

export const ExportGraph = {read}
