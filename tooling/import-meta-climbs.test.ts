import {describe, expect, test} from 'bun:test'
import {join} from 'node:path'

const REPO = join(import.meta.dir, '..')

/** The one file that owns operator's package root, so it alone may climb. */
const PACKAGE_ROOT = 'src/lib/package-root.ts'

const META = /import\.meta\.(?:dirname|dir|url|filename|path)\b/gu

const PARENT =
  /(['"`])(?:[^'"`\n]*\/)?\.\.(?:\/[^'"`\n]*)?\1|\/\.\.(?:\/|['"`])/u

/** The text of the call, or the line, that holds the character at `index`. */
function enclosing(text: string, index: number) {
  let depth = 0
  for (let start = index; start >= 0; start -= 1) {
    if (text[start] === ')') depth += 1
    if (text[start] === '(' && depth-- === 0) {
      let end = start
      for (let open = 0; end < text.length; end += 1) {
        if (text[end] === '(') open += 1
        if (text[end] === ')' && --open === 0) break
      }
      return text.slice(start, end + 1)
    }
  }
  const lineStart = text.lastIndexOf('\n', index) + 1
  const lineEnd = text.indexOf('\n', index)
  return text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd)
}

const BOUND =
  /\b(?:const|let|var)\s+([A-Za-z_]\w*)\s*=[^\n]*import\.meta\.(?:dirname|dir|url|filename|path)\b/gu

const NAME = /\b[A-Za-z_]\w*\b/gu

/** Where a source reads a variable it bound to an `import.meta` path. */
function uses(text: string) {
  const bound = new Set(Array.from(text.matchAll(BOUND), match => match[1]))
  return Array.from(text.matchAll(NAME)).filter(match => bound.has(match[0]))
}

/** Whether a source builds a `..` path from `import.meta`. */
function climbs(text: string) {
  return [...text.matchAll(META), ...uses(text)].some(match =>
    PARENT.test(enclosing(text, match.index))
  )
}

describe('climbing out of a folder with import.meta', () => {
  test.each([
    "resolve(import.meta.dir, '..', 'package.json')",
    "join(import.meta.dirname, '../skills')",
    "new URL('../package.json', import.meta.url)",
    'Bun.file(`${import.meta.dir}/../package.json`)',
    "resolve(\n  import.meta.dir,\n  '..',\n  '..'\n)",
    "const here = import.meta.dir\nconst root = join(here, '..')",
    "const url = import.meta.url\nnew URL('../package.json', url)",
  ])('%s climbs', source => {
    expect(climbs(source)).toBe(true)
  })

  test.each([
    "join(import.meta.dir, 'fixtures', 'stock.json')",
    "new URL('./stock.json', import.meta.url)",
    "const here = import.meta.dir\nconst label = '..'",
    "Bun.file(join(import.meta.dir, 'a..b.json'))",
    "const here = import.meta.dir\nconst file = join(here, 'stock.json')",
    "const here = '/tmp'\nconst root = join(here, '..')",
  ])('%s stays beside the file', source => {
    expect(climbs(source)).toBe(false)
  })

  test('no file under src/ climbs, except the package root', async () => {
    const glob = new Bun.Glob('src/**/*.{ts,tsx}')
    const paths = await Array.fromAsync(glob.scan({cwd: REPO}))
    const texts = await Promise.all(
      paths.map(async path => ({
        path,
        text: await Bun.file(join(REPO, path)).text(),
      }))
    )
    expect(paths.length).toBeGreaterThan(0)
    expect(
      texts
        .filter(({path, text}) => path !== PACKAGE_ROOT && climbs(text))
        .map(({path}) => path)
    ).toEqual([])
  })

  test('no test or fixture under src/ finds the repo from the working directory', async () => {
    const glob = new Bun.Glob('src/**/*.ts')
    const sources = await Array.fromAsync(glob.scan({cwd: REPO}))
    const paths = sources.filter(
      path => path.endsWith('.test.ts') || path.startsWith('src/fixtures/')
    )
    const texts = await Promise.all(
      paths.map(async path => ({
        path,
        text: await Bun.file(join(REPO, path)).text(),
      }))
    )
    expect(paths.length).toBeGreaterThan(0)
    expect(
      texts
        .filter(({text}) => /(?:=\s*|join\(\s*)process\.cwd\(\)/u.test(text))
        .map(({path}) => path)
    ).toEqual([])
  })
})
