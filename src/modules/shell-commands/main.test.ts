import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Option} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Project} from '../project/main.ts'
import {ShellCommands} from './main.ts'

/** A project whose `package.json` publishes these scripts, or none at all. */
function projectWith(scripts: Option.Option<Record<string, string>>) {
  const published = scripts.pipe(
    Option.flatMap(({test: script, 'test:file': testFile}) =>
      script === undefined
        ? Option.none()
        : Option.some({
            test: script,
            testFile: Option.fromUndefinedOr(testFile),
          })
    )
  )
  return ShellCommands.layerNoDeps.pipe(
    Layer.provide(
      Layer.mock(Project, {testScripts: () => Effect.succeed(published)})
    )
  )
}

const withTestScript = projectWith(Option.some({test: 'bun test --isolate'}))

async function prettier(command: string) {
  return EffectTest.run({
    layer: withTestScript,
    effect: Effect.gen(function* () {
      const shell = yield* ShellCommands
      return yield* shell.prettier(command)
    }),
  })
}

async function packageManager(command: string) {
  return EffectTest.run({
    layer: withTestScript,
    effect: Effect.gen(function* () {
      const shell = yield* ShellCommands
      return yield* shell.packageManager(command)
    }),
  })
}

interface BunTestCase {
  readonly command: string
  readonly scripts?: Option.Option<Record<string, string>>
}

async function bunTest(input: BunTestCase) {
  const {command, scripts = Option.some({test: 'bun test --isolate'})} = input
  return EffectTest.run({
    layer: projectWith(scripts),
    effect: Effect.gen(function* () {
      const shell = yield* ShellCommands
      return yield* shell.bunTest({command, root: '/project'})
    }),
  })
}

async function bunTestReason(scripts: Record<string, string>) {
  const reason = await bunTest({
    command: 'bun test',
    scripts: Option.some(scripts),
  })
  if (Option.isNone(reason)) throw new Error('expected a denial')
  return reason.value
}

describe('ShellCommands.prettier', () => {
  test.each([
    'prettier --write .',
    'npx prettier --check src',
    'bunx prettier@3 -w src',
    'bun x prettier .',
    'FOO=1 npx --yes prettier .',
    './node_modules/.bin/prettier --write .',
    'bun run fmt && npx prettier .',
    'cat a.ts | prettier --stdin-filepath a.ts',
    'bun run lint; prettier .',
    'bun run lint\nprettier .',
    'bash -c "npx prettier --write ."',
    "sh -lc 'prettier .'",
    '(cd pkg && prettier .)',
    'time env prettier .',
  ])('denies %j, naming oxfmt', async command => {
    expect(Option.getOrThrow(await prettier(command))).toContain('bun run fmt')
  })

  test.each([
    '',
    'bun run fmt',
    'git commit -m "drop prettier"',
    'grep -rn prettier src',
    'echo prettier',
    'bun run prettier-check',
    'npx @prettier/plugin-x',
    'git commit -m "run lint; prettier ."',
    "cat > notes.md <<'EOF'\nprettier --write .\nEOF",
    'echo "a; prettier ."',
    'echo a\\;prettier',
    'bash -c',
  ])('allows %j', async command => {
    expect(await prettier(command)).toEqual(Option.none())
  })
})

describe('ShellCommands.packageManager', () => {
  test.each([
    ['npm install', 'npm'],
    ['npx prettier --check src', 'npx'],
    ['pnpm add zod', 'pnpm'],
    ['pnpx create-app', 'pnpx'],
    ['yarn build', 'yarn'],
    ['corepack enable', 'corepack'],
    ['FOO=1 npm run build', 'npm'],
    ['time yarn test', 'yarn'],
    ['./node_modules/.bin/yarn', 'yarn'],
    ['/usr/bin/npx create-app@latest', 'npx'],
    ['bun run lint && npm publish', 'npm'],
    ['bun run lint; npx tsc', 'npx'],
    ['bun run lint\nnpm test', 'npm'],
    ['FOO=1\tnpm\ttest', 'npm'],
    ['bash -c "npm install"', 'npm'],
    ["sh -lc 'npx tsc'", 'npx'],
    ['env FOO=1 bash -c "yarn build"', 'yarn'],
    ['(cd pkg && npm test)', 'npm'],
    ['cat <<EOF\nnpm install\nEOF\nyarn', 'yarn'],
    ['cat <<-EOF\n\tnpm install\n\tEOF\nyarn', 'yarn'],
    ['cat << EOF\nnpm install\nEOF\nyarn', 'yarn'],
    ['echo "a\\"b"; npm test', 'npm'],
    ['cat <<< "x"\nnpm install', 'npm'],
    ['cat <<<x\nnpm install', 'npm'],
    ['echo a # note\nnpm install', 'npm'],
    ['echo a#b; npm install', 'npm'],
  ])('denies %j, naming %s', async (command, manager) => {
    expect(Option.getOrThrow(await packageManager(command))).toContain(
      `\`${manager}\` is not installed`
    )
  })

  test.each([
    '',
    'bun install',
    'bunx prettier .',
    'bun run build',
    'git commit -m "npm is gone"',
    'grep -rn npx src',
    'echo yarn',
    'cat package.json | grep npm',
    'bun x npm-check-updates',
    'git commit -m "bun run lint; npx tsc"',
    "cat > README.md <<'EOF'\nnpm install foo\nEOF",
    'cat <<EOF\nnpm install',
    'echo "npm install" > notes.txt',
    "echo 'a | npm'",
    'echo a"b npm"c',
    'bash -c "bun test"',
    'bash script.sh',
    'echo a # ; npm install',
    '# npm install',
    'cat <<< npm',
  ])('allows %j', async command => {
    expect(await packageManager(command)).toEqual(Option.none())
  })
})

describe('ShellCommands.bunTest', () => {
  test.each([
    'bun test',
    'bun test src',
    'bun test --parallel src tools dev',
    'TZ=UTC bun test . --isolate',
    'bun run lint && bun test',
    'bun run lint; bun test',
    'bun run lint\nbun test',
    'bash -c "bun test"',
    '(cd pkg && bun test)',
    '/usr/local/bin/bun test',
    'bun --smol test',
  ])('denies %j beside a test script', async command => {
    expect(Option.isSome(await bunTest({command}))).toBe(true)
  })

  test.each([
    '',
    'bun run test',
    'bun run test --coverage',
    'bun run test:visual',
    'bun run typecheck',
    'bun install',
    'bun add zod',
    'bun build ./src/index.ts',
    'bun x tsc',
    'cargo test',
    'make test',
    'bunx vitest',
    'git commit -m "bun test drops --parallel"',
    'grep -rn "bun test" docs',
    "cat > notes.md <<'EOF'\nbun test\nEOF",
    'bun scripts/test',
  ])('allows %j beside a test script', async command => {
    expect(await bunTest({command})).toEqual(Option.none())
  })

  test('allows a bare bun test when the project publishes no test script', async () => {
    expect(
      await bunTest({command: 'bun test', scripts: Option.none()})
    ).toEqual(Option.none())
  })

  test('names the script to run instead', async () => {
    const reason = await bunTestReason({test: 'bun test --isolate'})
    expect(reason).toContain(
      'Run `bun run test`, which runs `bun test --isolate`'
    )
    expect(reason).toContain('Every flag and path in it')
    expect(reason).not.toContain('root')
  })

  test('says a script with a root cannot narrow to one file', async () => {
    const reason = await bunTestReason({test: 'TZ=UTC bun test . --isolate'})
    expect(reason).toContain('Every flag in it')
    expect(reason).toContain('`bun run test <file>` still runs all of them')
    expect(reason).toContain('root `.` matches every file under it')
    expect(reason).toContain('drop the root from the `test` script')
    expect(reason).toContain('test-script-no-roots')
  })

  test('names every root the script passes', async () => {
    const reason = await bunTestReason({test: 'bun test src tools'})
    expect(reason).toContain(
      'roots `src` and `tools` match every file under them'
    )
  })

  test('sends a script with a root to `test:file` when it narrows', async () => {
    const reason = await bunTestReason({
      test: 'TZ=UTC bun test . --isolate',
      'test:file': 'TZ=UTC bun test --isolate',
    })
    expect(reason).toContain('use `bun run test:file <file>`')
    expect(reason).not.toContain('test-script-no-roots')
  })

  test('does not send a script to a `test:file` that has a root too', async () => {
    const reason = await bunTestReason({
      test: 'bun test . --isolate',
      'test:file': 'bun test . --isolate',
    })
    expect(reason).not.toContain('test:file')
    expect(reason).toContain('drop the root from the `test` script')
  })
})

async function roots(script: string) {
  return EffectTest.run({
    layer: withTestScript,
    effect: Effect.gen(function* () {
      const shell = yield* ShellCommands
      return yield* shell.bunTestRoots(script)
    }),
  })
}

describe('ShellCommands.bunTestRoots', () => {
  test.each([
    'bun test',
    'bun test --isolate',
    'TZ=UTC bun test --isolate',
    'bun test --timeout 10000 --isolate',
    'bun test -t "adds two" --bail=2',
    'bun test --preload ./setup.ts',
    'bun run build',
    'vitest run src',
    'bun scripts/test src',
    'bun test 2>&1 | tee out.log',
    'bun test > out.txt',
    'bun test --isolate >/dev/null',
    'bun test < /dev/null',
  ])('finds no root in %j', async script => {
    expect(await roots(script)).toEqual([])
  })

  test.each([
    ['TZ=UTC bun test . --isolate', ['.']],
    ['bun test . .claude/hooks --isolate', ['.', '.claude/hooks']],
    ['bun test --parallel src tools', ['src', 'tools']],
    ['bun test --timeout 5000 src', ['src']],
    ['bun test --isolate -- src', ['src']],
    ['bun test "src dir"', ['src dir']],
    ['bun run lint && bun test src', ['src']],
    ['/usr/local/bin/bun test src', ['src']],
    ['bun test src 2>/dev/null', ['src']],
    ['bun test src >> out.log', ['src']],
    ['bun --smol test src', ['src']],
    ['sh -c "bun test src"', ['src']],
    ['bun test --bail 3', ['3']],
  ])('finds the roots of %j', async (script, expected) => {
    expect(await roots(script)).toEqual(expected)
  })
})
