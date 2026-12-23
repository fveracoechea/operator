import {expect, test} from 'bun:test'
import {existsSync, readFileSync} from 'node:fs'
import {dirname, join, normalize} from 'node:path'

import {ROOT, at, githubFiles, listOf, readYaml, treeOf} from './yaml.ts'

const PATH = String.raw`([\w.-]+(?:/[\w.-]+)*)`

/** A file that holds an action, named by its folder in a `uses:` line. */
function actionFile(path: string) {
  return /\.ya?ml$/.test(path) ? path : join(path, 'action.yml')
}

/**
 * Each operator path that a GitHub workflow or action file names, as a repo
 * path: an operator GitHub workflow or action it uses, a path under the
 * operator root that an action resolves, a path beside the action itself, and a
 * script that Bun runs.
 */
function namedPaths(file: string, text: string) {
  const forms: [RegExp, (path: string) => string][] = [
    [
      new RegExp(String.raw`uses:\s*fveracoechea/operator/${PATH}@`, 'g'),
      actionFile,
    ],
    [
      new RegExp(String.raw`uses:\s*\./(?:[\w.-]+/)*?(\.github/${PATH})`, 'g'),
      actionFile,
    ],
    [
      new RegExp(
        String.raw`\$\{\{\s*steps\.operator\.outputs\.root\s*\}\}/${PATH}`,
        'g'
      ),
      path => path,
    ],
    [
      new RegExp(
        String.raw`(?:\$\{\{\s*github\.action_path\s*\}\}|\$\{?(?:GITHUB_)?ACTION_PATH\}?)/${PATH}`,
        'g'
      ),
      path => join(dirname(file), path),
    ],
    [
      new RegExp(
        String.raw`\bbun\s+(?:run\s+)?(?:--\S+\s+)*([\w.-]+(?:/[\w.-]+)+\.(?:ts|js|sh))\b`,
        'g'
      ),
      path => path,
    ],
  ]
  return forms.flatMap(([form, resolve]) =>
    [...text.matchAll(form)].map(match => normalize(resolve(match[1] ?? '')))
  )
}

test('the path test reads each way a GitHub workflow or action names an operator path', () => {
  const text = [
    'uses: fveracoechea/operator/.github/workflows/review.yml@main',
    'uses: fveracoechea/operator/.github/actions/post@main',
    'uses: ./.github/actions/setup',
    'uses: ./.operator/.github/actions/check',
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    'ENTRY: ${{ steps.operator.outputs.root }}/tooling/post.ts',
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    'RULES: ${{ github.action_path }}/../../../skills/rules/SKILL.md',
    'run: bash "$ACTION_PATH/sync.sh"',
    'root="$(cd "$GITHUB_ACTION_PATH/../../.." && pwd)"',
    'run: bun run tooling/ledger/main.ts --publish',
    'run: bun --no-env-file src/cli.ts workflow',
  ].join('\n')
  expect(namedPaths('.github/actions/example/action.yml', text)).toEqual([
    '.github/workflows/review.yml',
    '.github/actions/post/action.yml',
    '.github/actions/setup/action.yml',
    '.github/actions/check/action.yml',
    'tooling/post.ts',
    'skills/rules/SKILL.md',
    '.github/actions/example/sync.sh',
    '.',
    'tooling/ledger/main.ts',
    'src/cli.ts',
  ])
})

test('every operator path that a GitHub workflow or an action names exists', () => {
  const files = githubFiles()
  const named = files.flatMap(file =>
    namedPaths(file, readFileSync(join(ROOT, file), 'utf8')).map(path => ({
      file,
      path,
    }))
  )
  expect(files).toContain('.github/workflows/quality.yml')
  expect(files).toContain('.github/actions/sync-skills/action.yml')
  expect(named.length).toBeGreaterThan(files.length)
  expect(named.filter(({path}) => !existsSync(join(ROOT, path)))).toEqual([])
})

/** Each `paths` and `paths-ignore` filter of a GitHub workflow's triggers. */
function triggerFilters(file: string) {
  return Object.values(treeOf(readYaml(file).on)).flatMap(trigger =>
    ['paths', 'paths-ignore'].flatMap(key =>
      listOf(at(trigger, key)).map(filter => String(filter).replace(/^!/, ''))
    )
  )
}

function matchesAFile(filter: string) {
  const files = new Bun.Glob(filter).scanSync({cwd: ROOT, dot: true})
  return files.next().done !== true
}

test('every paths filter of a GitHub workflow trigger matches a file in operator', () => {
  const filters = githubFiles().flatMap(file =>
    triggerFilters(file).map(filter => ({file, filter}))
  )
  expect(filters.length).toBeGreaterThan(0)
  expect(filters.filter(({filter}) => !matchesAFile(filter))).toEqual([])
})
