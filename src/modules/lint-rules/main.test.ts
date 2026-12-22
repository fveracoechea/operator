import {describe, expect, test} from 'bun:test'
import {Schema} from 'effect'

import {Layout, LintRules} from './main.ts'

const ROOT = '/work/app'

function layoutOf(settings: typeof Layout.Encoded) {
  return LintRules.layout.of({
    layout: Schema.decodeSync(Layout)(settings),
    cwd: ROOT,
  })
}

describe('LintRules.layout.of', () => {
  test('makes every root absolute from the project root, with the defaults filled in', () => {
    const layout = layoutOf({projectRoot: 'web', modulesRoot: 'app/features'})
    expect(layout.projectRoot).toBe('/work/app/web')
    expect(layout.applicationRoots).toEqual(['/work/app/web/src'])
    expect(layout.moduleRoots).toEqual(['/work/app/web/app/features'])
    expect(layout.libraryRoots).toEqual(['/work/app/web/src/lib'])
    expect(layout.capabilities).toEqual([])
  })

  test('moduleRoots wins over modulesRoot, and capabilities are folder names', () => {
    const layout = layoutOf({
      moduleRoots: ['src/modules', 'src/shared'],
      modulesRoot: 'ignored',
      capabilities: ['git', 'agent-host'],
    })
    expect(layout.moduleRoots).toEqual([
      '/work/app/src/modules',
      '/work/app/src/shared',
    ])
    expect(layout.capabilities).toEqual(['git', 'agent-host'])
    expect(() =>
      Schema.decodeSync(Layout)({capabilities: ['src/modules/git']})
    ).toThrow()
  })
})

describe('LintRules.layout.owners', () => {
  test('every folder below a module root with production code at any depth owns code', () => {
    const layout = layoutOf({exclusions: ['src/modules/movie/generated']})
    const owners = LintRules.layout.owners({
      layout,
      files: [
        '/work/app/src/modules/movie/selectors/value.ts',
        '/work/app/src/modules/movie/generated/client.ts',
        '/work/app/src/modules/show/main.test.ts',
        '/work/app/src/modules/show/types.d.ts',
        '/work/app/src/modules/flat.ts',
        '/work/app/src/lib/files.ts',
      ],
    })
    expect([...owners].toSorted()).toEqual([
      '/work/app/src/modules/movie',
      '/work/app/src/modules/movie/selectors',
    ])
    expect(
      LintRules.layout.ownerOf(
        '/work/app/src/modules/movie/selectors/value.ts',
        owners
      )
    ).toBe('/work/app/src/modules/movie/selectors')
    expect(
      LintRules.layout.ownerOf('/work/app/src/lib/files.ts', owners)
    ).toBeUndefined()
  })
})

describe('LintRules.layout.resolveImport', () => {
  const layout = layoutOf({})
  const files = new Set([
    '/work/app/src/modules/show/main.ts',
    '/work/app/src/modules/movie/ui/main.tsx',
  ])
  const importer = '/work/app/src/modules/movie/main.ts'

  test('reaches a project file through a relative path or an alias, with or without its extension', () => {
    for (const specifier of [
      '../show/main.ts',
      '../show/main',
      '@/modules/show/main.ts',
    ])
      expect(
        LintRules.layout.resolveImport({
          layout,
          importer,
          specifier,
          isFile: path => files.has(path),
        })
      ).toBe('/work/app/src/modules/show/main.ts')
    expect(
      LintRules.layout.resolveImport({
        layout,
        importer,
        specifier: './ui/main',
        isFile: path => files.has(path),
      })
    ).toBe('/work/app/src/modules/movie/ui/main.tsx')
  })

  test('a package specifier reaches no project file', () => {
    expect(
      LintRules.layout.resolveImport({
        layout,
        importer,
        specifier: 'effect',
        isFile: path => files.has(path),
      })
    ).toBeUndefined()
  })
})
