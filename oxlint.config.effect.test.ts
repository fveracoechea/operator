import {afterAll, beforeAll, describe, expect, test} from 'bun:test'
import {Schema} from 'effect'
import {cp, mkdtemp, rm, symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {guidanceTopic} from './src/fixtures/lint-project.ts'

const REPO = import.meta.dir

const Report = Schema.Struct({
  diagnostics: Schema.Array(
    Schema.Struct({
      code: Schema.NullOr(Schema.String),
      filename: Schema.String,
      message: Schema.String,
      severity: Schema.String,
      labels: Schema.Array(
        Schema.Struct({
          span: Schema.Struct({line: Schema.Number, column: Schema.Number}),
        })
      ),
    })
  ),
})

const PROBE = `lint-probe-${crypto.randomUUID().slice(0, 8)}`

/**
 * The config and the probes live in a copy of the tracked tree, at the same
 * repo-relative paths the config scopes its rules by, so no probe ever lands
 * in the real `src/` that other tests pack and scan.
 */
let root = ''

const at = {
  src: (name: string) => `src/${PROBE}/${name}`,
  module: `src/modules/${PROBE}/main.ts`,
  caller: `src/modules/${PROBE}/caller.ts`,
  toCommand: `src/modules/${PROBE}/to-command.ts`,
  toHook: `src/modules/${PROBE}/to-hook.ts`,
  workflow: `src/workflows/${PROBE}/run.ts`,
  lib: `src/lib/${PROBE}/helper.ts`,
  old: `tooling/${PROBE}/old.ts`,
  oldComment: `tooling/${PROBE}/comment.ts`,
}

const IMPORTS = {
  'zod.ts': "import {z} from 'zod'\n\nexport const name = z.string()\n",
  'zod-mini.ts':
    "import {z} from 'zod/mini'\n\nexport const name = z.string()\n",
  'parse-args.ts':
    "import {parseArgs} from 'node:util'\n\nexport const parse = parseArgs\n",
  'util.ts':
    "import {parseArgs} from 'util'\n\nexport const parse = parseArgs\n",
  'file-system.ts':
    "import {FileSystem} from 'effect'\n\nexport const files = FileSystem.FileSystem\n",
  'path.ts': "import {Path} from 'effect'\n\nexport const paths = Path.Path\n",
  'file-system-module.ts':
    "import * as FileSystem from 'effect/FileSystem'\n\nexport const files = FileSystem\n",
  'path-module.ts':
    "import * as Path from 'effect/Path'\n\nexport const paths = Path\n",
  'process.ts':
    "import {ChildProcess} from 'effect/process'\n\nexport const process = ChildProcess\n",
  'bun-file-system.ts':
    "import {BunFileSystem} from '@effect/platform-bun'\n\nexport const files = BunFileSystem\n",
  'effect-vitest.ts':
    "import {it} from '@effect/vitest'\n\nexport const check = it\n",
  'vitest.ts': "import {it} from 'vitest'\n\nexport const check = it\n",
  'actions.ts':
    "import {getInput} from '@actions/core'\n\nexport const input = getInput\n",
}

const PROVIDE =
  "import {Effect, Layer} from 'effect'\n\nexport const run = Effect.succeed(1).pipe(Effect.provide(Layer.empty))\n"

const PROVIDE_CONTEXT =
  "import {Context, Effect} from 'effect'\n\nexport const run = Effect.succeed(1).pipe(Effect.provideContext(Context.empty()))\n"

const MOCK_SERVICE = `
interface ReaderShape {
  read(): number
}

class Reader extends Context.Service<Reader, ReaderShape>()('Reader') {}
`

const ROOT_LAYER = "import {Context, Layer} from 'effect'\n"
const PARTIAL_LAYER = `${ROOT_LAYER}${MOCK_SERVICE}\nexport const layerTest = Layer.mock(Reader, {})\n`
const COMPLETE_LAYER = `${ROOT_LAYER}${MOCK_SERVICE}\nexport const layerTest = Layer.succeed(Reader, {read: () => 3})\n`
const LAYER_MOCK_RULE = 'operator(no-production-layer-mock)'
const LAYER_MOCK_PROBE = at.src('partial-layer.ts')
const COMPLETE_LAYER_PROBE = at.src('make-test.ts')
const DEFAULT_LAYER_PROBE = at.src('parameter-default.ts')

const MOCK_VIOLATIONS = {
  [at.src('alias.ts')]:
    `import {Context, Layer as L} from 'effect'\n${MOCK_SERVICE}\nexport const fake = L.mock(Reader, {})\n`,
  [at.src('namespace.ts')]:
    `import * as Fx from 'effect'\nconst {Context} = Fx\n${MOCK_SERVICE}\nexport const fake = Fx.Layer['mock'](Reader, {})\n`,
  [at.src('subpath.ts')]:
    `import {Context} from 'effect'\nimport * as L from 'effect/Layer'\n${MOCK_SERVICE}\nexport const fake = L.mock(Reader, {})\n`,
  [at.src('named.ts')]:
    `import {Context} from 'effect'\nimport {mock} from 'effect/Layer'\n${MOCK_SERVICE}\nexport const fake = mock(Reader, {})\n`,
  [at.src('named-alias.mts')]:
    `import {Context} from 'effect'\nimport {mock as makePartial} from 'effect/Layer'\n${MOCK_SERVICE}\nexport const fake = makePartial(Reader, {})\n`,
  [DEFAULT_LAYER_PROBE]: `${ROOT_LAYER}${MOCK_SERVICE}
export function call(value = Layer.mock(Reader, {})) {
  const Layer = {mock: () => 3}
  return [value, Layer.mock()]
}
`,
  [at.src('adapter/make-test.ts')]: PARTIAL_LAYER,
  [at.src('adapter.fixture.ts')]: PARTIAL_LAYER,
}

const MOCK_PERMITTED = {
  [at.src('partial-layer.test.ts')]: PARTIAL_LAYER,
  [at.src('partial-layer.spec.mts')]: PARTIAL_LAYER,
  [at.src('fixtures/partial-layer.ts')]: PARTIAL_LAYER,
  [at.src('unrelated-layer.ts')]:
    'const Layer = {mock: () => 3}\nexport const result = Layer.mock()\n',
  [at.src('shadowed-layer.ts')]:
    "import {Layer} from 'effect'\nexport const empty = Layer.empty\nexport function call(Layer: {mock(): number}) {return Layer.mock()}\n",
  [at.src('shadowed-mock.ts')]:
    "import {mock as makePartial} from 'effect/Layer'\nexport const reference = makePartial\nexport function call(makePartial: () => number) {return makePartial()}\n",
}

const files: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(IMPORTS).map(([name, text]) => [at.src(name), text])
  ),
  [at.module]: PROVIDE,
  [at.workflow]: PROVIDE_CONTEXT,
  [at.caller]: `import '../../workflows/${PROBE}/run.ts'\n\nexport const probe = 1\n`,
  [at.toCommand]: `import '../../commands/${PROBE}.ts'\n\nexport const probe = 1\n`,
  [at.toHook]: `import '../../hooks/${PROBE}.ts'\n\nexport const probe = 1\n`,
  [at.lib]: PROVIDE_CONTEXT,
  [at.src('entry.ts')]: PROVIDE,
  [at.src('ci-env.ts')]:
    "import {Config} from 'effect'\n\nexport const sha = Config.String('GITHUB_SHA')\n",
  [at.src('runner.test.ts')]:
    "import {test} from 'bun:test'\nimport {Effect} from 'effect'\n\ntest('stock', async () => Effect.runPromise(Effect.succeed(3)))\n",
  [LAYER_MOCK_PROBE]: PARTIAL_LAYER,
  [COMPLETE_LAYER_PROBE]: COMPLETE_LAYER,
  ...MOCK_VIOLATIONS,
  ...MOCK_PERMITTED,
  [at.src('async.ts')]: 'export async function stock() {\n  return 3\n}\n',
  [at.old]: 'export async function stock() {\n  return 3\n}\n',
  [at.src('arrow.ts')]:
    '/** Doubles a count. */\nexport const double = (n: number) => n * 2\n',
  [at.src('disable.ts')]:
    '/* eslint-disable -- generated */\n/** One. */\nexport const a = 1\n',
  [at.src('comment.ts')]: '// One.\nexport const a = 1\n',
  [at.oldComment]: '// One.\nexport const a = 1\n',
  [at.src('long-jsdoc.ts')]: '/** One. Two. */\nexport const a = 1\n',
}

let codes = new Map<string, string[]>()
let effectCodes = new Map<string, string[]>()
let localDiagnostics: (typeof Report.Type)['diagnostics'] = []

async function lint(paths: string[], runner: 'native' | 'effect') {
  const command =
    runner === 'native' ? ['lint', '--no-script'] : ['run', 'lint:effect']
  const child = Bun.spawn(['bun', ...command, '-f', 'json', ...paths], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  try {
    return Schema.decodeUnknownSync(Report)(JSON.parse(stdout)).diagnostics
  } catch (error) {
    throw new Error(`oxlint gave no report:\n${stdout}${stderr}`, {
      cause: error,
    })
  }
}

function codesFor(path: string, runner: 'native' | 'effect' = 'native') {
  return (runner === 'native' ? codes : effectCodes).get(path) ?? []
}

async function gitPaths(args: string[]) {
  const child = Bun.spawn(['git', 'ls-files', '-z', ...args], {
    cwd: REPO,
    stdout: 'pipe',
  })
  const [stdout] = await Promise.all([
    new Response(child.stdout).text(),
    child.exited,
  ])
  return stdout.split('\0').filter(Boolean)
}

async function copyOfTrackedTree() {
  const copy = await mkdtemp(join(tmpdir(), 'operator-oxlint-config-'))
  const [tracked, deleted] = await Promise.all([
    gitPaths([]),
    gitPaths(['--deleted']),
  ])
  const gone = new Set(deleted)
  await Promise.all(
    tracked
      .filter(path => !gone.has(path))
      .map(async path =>
        cp(join(REPO, path), join(copy, path), {verbatimSymlinks: true})
      )
  )
  await symlink(join(REPO, 'node_modules'), join(copy, 'node_modules'))
  return copy
}

async function diagnosticsByFile(runner: 'native' | 'effect') {
  const diagnostics = await lint(Object.keys(files), runner)
  if (runner === 'native') localDiagnostics = diagnostics
  return new Map(
    Object.keys(files).map(path => [
      path,
      diagnostics
        .filter(diagnostic => diagnostic.filename === path)
        .map(diagnostic => diagnostic.code ?? 'unknown'),
    ])
  )
}

beforeAll(async () => {
  root = await copyOfTrackedTree()
  await Promise.all(
    Object.entries(files).map(async ([path, text]) =>
      Bun.write(join(root, path), text)
    )
  )
  const [native, effect] = await Promise.all([
    diagnosticsByFile('native'),
    diagnosticsByFile('effect'),
  ])
  codes = native
  effectCodes = effect
}, 60_000)

afterAll(async () => rm(root, {recursive: true, force: true}))

describe("operator's repo lint configuration", () => {
  test('both linters agree on the shared Operator and restricted import diagnostics', () => {
    function shared(code: string) {
      return (
        code === 'eslint(no-restricted-imports)' ||
        (code.startsWith('operator(') &&
          code !== 'operator(jsdoc-only)' &&
          code !== 'operator(disable-reason)')
      )
    }
    for (const path of Object.keys(files)) {
      expect(codesFor(path).filter(shared).toSorted()).toEqual(
        codesFor(path, 'effect').filter(shared).toSorted()
      )
    }
  })

  test.each(Object.keys(IMPORTS))('src/ rejects the import in %s', name => {
    expect(codesFor(at.src(name))).toContain('eslint(no-restricted-imports)')
  })

  test('src/modules bans Effect.provide', () => {
    expect(codesFor(at.module)).toContain('operator(provide-at-entry)')
  })

  test('src/workflows bans Effect.provideContext', () => {
    expect(codesFor(at.workflow)).toContain('operator(provide-at-entry)')
  })

  test('any other src/ file bans Effect.provideContext', () => {
    expect(codesFor(at.lib)).toContain('operator(provide-at-entry)')
  })

  test('an entry outside the modules and Workflows may provide a Layer', () => {
    expect(codesFor(at.src('entry.ts'))).not.toContain(
      'operator(provide-at-entry)'
    )
  })

  test('a module that imports a Workflow fails, from the caller roots in settings.operator', () => {
    expect(codesFor(at.caller)).toContain('operator(caller-imports)')
  })

  test.each([
    ['a Command', at.toCommand],
    ['a Hook', at.toHook],
  ])('a module that imports %s fails', (_caller, path) => {
    expect(codesFor(path)).toContain('operator(caller-imports)')
  })

  test('EffectOperations alone may provide a captured context', async () => {
    const diagnostics = await lint(['src/lib/effect-operations.ts'], 'effect')
    expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual([])
  }, 60_000)

  test('src/ rejects a GitHub Actions variable outside the CLI target', () => {
    expect(codesFor(at.src('ci-env.ts'))).toContain('operator(no-ci-env)')
  })

  test('a src/ test that runs an Effect by hand fails', () => {
    expect(codesFor(at.src('runner.test.ts'))).toContain(
      'operator(effect-test-runner)'
    )
  })

  test('a partial Layer fails at the production call and points to the fix', async () => {
    const diagnostic = localDiagnostics.find(
      item =>
        item.filename === LAYER_MOCK_PROBE && item.code === LAYER_MOCK_RULE
    )
    expect(diagnostic).toMatchObject({
      severity: 'error',
      labels: [{span: {line: 9, column: 26}}],
    })
    expect(diagnostic?.message).toContain('`Layer.mock`')
    expect(await guidanceTopic(diagnostic?.message)).toBe(
      'deep-modules/effect.md'
    )
    expect(codesFor(COMPLETE_LAYER_PROBE)).toEqual([])
  })

  test('a partial Layer in a parameter default resolves even when the body shadows the import', () => {
    const diagnostics = localDiagnostics.filter(
      item =>
        item.filename === DEFAULT_LAYER_PROBE && item.code === LAYER_MOCK_RULE
    )
    expect(diagnostics.map(({labels}) => labels[0]?.span.line)).toEqual([9])
  })

  test.each(Object.keys(MOCK_VIOLATIONS))(
    '%s fails for a partial Layer call',
    path => {
      expect(codesFor(path).filter(code => code === LAYER_MOCK_RULE)).toEqual([
        LAYER_MOCK_RULE,
      ])
    }
  )

  test.each(Object.keys(MOCK_PERMITTED))('%s may call mock', path => {
    expect(codesFor(path)).not.toContain(LAYER_MOCK_RULE)
  })

  test('a named arrow fails func-style', () => {
    expect(codesFor(at.src('arrow.ts'))).toContain('eslint(func-style)')
  })

  test('a disable that names no rule fails, even with a reason', () => {
    expect(codesFor(at.src('disable.ts'))).toContain(
      'unicorn(no-abusive-eslint-disable)'
    )
  })

  test('the comment rules hold src/ and tooling/', () => {
    expect(codesFor(at.src('comment.ts'), 'effect')).toContain(
      'operator(jsdoc-only)'
    )
    expect(codesFor(at.oldComment, 'effect')).toEqual(['operator(jsdoc-only)'])
  })

  test('a JSDoc of two sentences fails in src/', () => {
    expect(codesFor(at.src('long-jsdoc.ts'))).toContain(
      'operator(one-sentence-jsdoc)'
    )
  })

  test('the Effect rules hold src/ and leave the old folders alone', () => {
    expect(codesFor(at.src('async.ts'), 'effect')).toContain(
      'effecttsgo(async-function)'
    )
    expect(codesFor(at.old, 'effect')).toEqual([])
  })
})

describe("the unstable APIs src/'s tsconfig allows", () => {
  test('hold no import that lint bans in src/', async () => {
    const tsconfig = await Bun.file(join(REPO, 'src/tsconfig.json')).text()
    const allowed = /"allowedUnstableApis": \[(?<list>[^\]]*)\]/u.exec(tsconfig)
      ?.groups?.list
    expect(allowed).toContain('"effect/cli"')
    for (const [name, probe] of [
      ['effect/process', 'process.ts'],
      ['effect/FileSystem', 'file-system-module.ts'],
      ['effect/Path', 'path-module.ts'],
    ] as const) {
      expect(codesFor(at.src(probe))).toContain('eslint(no-restricted-imports)')
      expect(allowed).not.toContain(`"${name}"`)
    }
  })
})
