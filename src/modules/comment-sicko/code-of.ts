import {Effect, Option} from 'effect'

export interface CodeOfInput {
  readonly path: string
  readonly text: string
}

const SCRIPT_LOADERS = {
  ts: 'ts',
  mts: 'ts',
  cts: 'ts',
  tsx: 'tsx',
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  jsx: 'jsx',
} as const

function scriptLoaderOf(path: string) {
  const extension = path.slice(path.lastIndexOf('.') + 1)
  return Object.entries(SCRIPT_LOADERS).find(
    ([name]) => name === extension
  )?.[1]
}

/** The entry name Bun builds a stylesheet from, which no file on disk holds. */
const SHEET = '/operator-comment-sicko/sheet.css'

const sheetCode = Effect.fnUntraced(function* (text: string) {
  const built = yield* Effect.promise(() =>
    Bun.build({
      entrypoints: [SHEET],
      files: {[SHEET]: text},
      minify: true,
      throw: false,
    })
  )
  const [output] = built.outputs
  if (!built.success || output === undefined) return Option.none<string>()
  const code = yield* Effect.promise(() => output.text())
  return Option.some(code)
})

/**
 * A source file's code with its comments and layout gone, as minifying leaves
 * it, so two texts with the same code compare equal; none when it fails to
 * parse.
 */
export const codeOf = Effect.fnUntraced(function* (input: CodeOfInput) {
  const {path, text} = input
  if (path.endsWith('.css')) return yield* sheetCode(text)
  const loader = scriptLoaderOf(path)
  if (loader === undefined) return Option.none<string>()
  const transpiler = new Bun.Transpiler({loader, minifyWhitespace: true})
  return yield* Effect.try({
    try: () => Option.some(transpiler.transformSync(text)),
    catch: () => 'unparsable' as const,
  }).pipe(Effect.orElseSucceed(() => Option.none<string>()))
})
