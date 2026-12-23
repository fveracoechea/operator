import {expect, test} from 'bun:test'
import {Schema} from 'effect'
import {existsSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

import {repoRoot} from './skill-tree.ts'

const Steps = Schema.optionalKey(
  Schema.Array(Schema.Struct({run: Schema.optionalKey(Schema.String)}))
)
const WorkflowOrAction = Schema.Struct({
  jobs: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Struct({steps: Steps}))
  ),
  runs: Schema.optionalKey(Schema.Struct({steps: Steps})),
})

/** A heredoc into a script file, an inline eval, or a module import. */
const EMBEDDED_SCRIPT =
  /<<-?\s*['"]?\w+['"]?\s*>\s*\S+\.[cm]?[jt]sx?\b|>\s*\S+\.[cm]?[jt]sx?\s*<<|\bbun\s+(?:-e|--eval|-p|--print)\b|^\s*import\s.*\sfrom\s+['"]/m

/**
 * Every workflow and action under `.github`, which may embed no script and may
 * name only operator files that exist.
 *
 * @see tooling/README.md, section `github-yaml.test.ts`
 */
const yamlFiles = [
  ...new Bun.Glob('.github/**/*.{yml,yaml}').scanSync({
    cwd: repoRoot,
    dot: true,
  }),
]

function runBlocks(path: string) {
  const {jobs, runs} = Schema.decodeUnknownSync(WorkflowOrAction)(
    Bun.YAML.parse(readFileSync(join(repoRoot, path), 'utf8'))
  )
  const steps = [
    ...Object.values(jobs ?? {}).flatMap(job => job.steps ?? []),
    ...(runs?.steps ?? []),
  ]
  return steps.flatMap(step => (step.run === undefined ? [] : [step.run]))
}

function missing(paths: string[]) {
  return paths.filter(path => !existsSync(join(repoRoot, path)))
}

test('no workflow or action embeds a script', () => {
  const embeds = yamlFiles.flatMap(path =>
    runBlocks(path)
      .filter(script => EMBEDDED_SCRIPT.test(script))
      .map(script => `${path}: ${script.split('\n')[0]}`)
  )
  expect(embeds).toEqual([])
})

test('every operator workflow and action a workflow names exists', () => {
  const named = yamlFiles.flatMap(path =>
    [
      ...readFileSync(join(repoRoot, path), 'utf8').matchAll(
        /uses:\s*fveracoechea\/operator\/(\S+)@\S+/g
      ),
    ].map(([, used = '']) =>
      used.endsWith('.yml') ? used : join(used, 'action.yml')
    )
  )
  expect(named).toContain('.github/actions/agent-review-run/action.yml')
  expect(missing(named)).toEqual([])
})

test('both ADR review jobs agree on SKIP_BY_DESIGN', () => {
  const expressions = [
    '.github/workflows/adr-review.yml',
    '.github/workflows/adr-review-poster.yml',
  ]
    .map(path => readFileSync(join(repoRoot, path), 'utf8'))
    .map(text => /(?:SKIP_BY_DESIGN|skip-by-design): (.+)/.exec(text)?.[1])
  expect(expressions[0]).toBeDefined()
  expect(new Set(expressions).size).toBe(1)
})
