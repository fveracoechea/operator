import {expect, test} from 'bun:test'
import {Schema} from 'effect'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {repoRoot} from './skill-tree.ts'

function yaml(path: string): unknown {
  return Bun.YAML.parse(readFileSync(join(repoRoot, path), 'utf8'))
}

function runStep(
  step: typeof Step.Type | undefined,
  env: Record<string, string>
) {
  return Bun.spawnSync(['bash', '-c', step?.run ?? 'exit 2'], {
    env: {PATH: process.env.PATH, ...env},
  })
}

const Text = Schema.optionalKey(Schema.String)
const Values = Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
const Step = Schema.Struct({
  id: Text,
  name: Text,
  uses: Text,
  run: Text,
  if: Text,
  with: Values,
  env: Values,
})
const Job = Schema.Struct({
  if: Text,
  uses: Text,
  environment: Schema.optionalKey(Schema.Unknown),
  permissions: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  with: Values,
  secrets: Schema.optionalKey(Schema.Unknown),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  steps: Schema.optionalKey(Schema.Array(Step)),
})
const Workflow = Schema.Struct({
  on: Schema.Struct({
    workflow_call: Schema.Struct({
      inputs: Schema.Record(
        Schema.String,
        Schema.Struct({default: Schema.optionalKey(Schema.Unknown)})
      ),
      secrets: Schema.optionalKey(
        Schema.Record(Schema.String, Schema.Struct({required: Schema.Boolean}))
      ),
    }),
  }),
  jobs: Schema.Record(Schema.String, Job),
})
const decodeWorkflow = Schema.decodeUnknownSync(Workflow)

/**
 * The round workflow, in which no job can write, beside the post workflow,
 * whose job alone holds the App token.
 *
 * @see tooling/README.md, section `agent-review-workflows.test.ts`
 */
const round = decodeWorkflow(yaml('.github/workflows/agent-review.yml'))
const post = decodeWorkflow(yaml('.github/workflows/agent-review-post.yml'))
const postSteps = Object.values(post.jobs).flatMap(job => job.steps ?? [])
const mint = postSteps.find(s =>
  s.uses?.startsWith('actions/create-github-app-token@')
)
const [postJob] = Object.values(post.jobs)

test('no job of the round can write', () => {
  const writes = Object.entries(round.jobs).flatMap(([name, job]) =>
    Object.entries(job.permissions ?? {}).flatMap(([scope, level]) =>
      level === 'read' ? [] : [`${name}: ${scope}: ${level}`]
    )
  )
  expect(writes).toEqual([])
})

test('only the post job and the weekly ledger mint an App token, and the post job always mints', () => {
  const reviewFiles = [
    '.github/workflows/*review*.yml',
    '.github/actions/*review*/action.yml',
  ].flatMap(pattern => [
    ...new Bun.Glob(pattern).scanSync({cwd: repoRoot, dot: true}),
  ])
  expect(reviewFiles).toContain('.github/workflows/agent-review.yml')
  const minters = reviewFiles.filter(path =>
    readFileSync(join(repoRoot, path), 'utf8').includes(
      'actions/create-github-app-token@'
    )
  )
  expect(minters.sort()).toEqual([
    '.github/workflows/agent-review-post.yml',
    '.github/workflows/review-ledger.yml',
  ])
  expect(mint?.if).toBeUndefined()
})

test('the opinion fixtures workflow runs each action from this pull request or from a pinned commit', () => {
  const Pinned = Schema.Struct({
    jobs: Schema.Record(
      Schema.String,
      Schema.Struct({
        uses: Text,
        steps: Schema.optionalKey(Schema.Array(Schema.Struct({uses: Text}))),
      })
    ),
  })
  const unpinned = Object.values(
    Schema.decodeUnknownSync(Pinned)(
      yaml('.github/workflows/opinion-fixtures.yml')
    ).jobs
  )
    .flatMap(job => [job.uses, ...(job.steps ?? []).map(step => step.uses)])
    .filter(
      (uses): uses is string =>
        uses !== undefined &&
        !uses.startsWith('./') &&
        !/@[0-9a-f]{40}$/.test(uses)
    )
  expect(unpinned).toEqual([])
})

test('a caller can pass the App key as a secret, and the post job reads the same name from its environment', () => {
  expect(post.on.workflow_call.secrets).toMatchObject({
    AGENT_REVIEW_APP_PRIVATE_KEY: {required: false},
  })
  expect(Object.keys(post.on.workflow_call.secrets ?? {})).toEqual([
    'AGENT_REVIEW_APP_PRIVATE_KEY',
    'AGENT_REVIEW_RECORDS_KEY',
  ])
  expect(mint?.with?.['private-key']).toBe(
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    '${{ secrets.AGENT_REVIEW_APP_PRIVATE_KEY }}'
  )
})

test('the post job names no environment unless the caller gives one', () => {
  expect(post.on.workflow_call.inputs.environment?.default).toBe('')
  // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
  expect(postJob?.environment).toBe('${{ inputs.environment }}')
})

test('the caller gives the App client ID or App ID as an input, or the variable does', () => {
  expect(post.on.workflow_call.inputs['app-id']?.default).toBe('')
  expect(mint?.with?.['client-id']).toBe(
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    '${{ inputs.app-id || vars.AGENT_REVIEW_APP_CLIENT_ID }}'
  )
  expect(mint?.with?.['app-id']).toBeUndefined()
})

test('an empty App key fails the job before the mint, and the error names both ways to pass it', () => {
  const check = postSteps.find(s => s.name === 'Check the App key')
  expect(check).toBeDefined()
  expect(postSteps.indexOf(check ?? {})).toBeLessThan(
    postSteps.indexOf(mint ?? {})
  )
  expect(check?.if).toBeUndefined()
  expect(check?.env?.HAS_KEY).toBe(
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    "${{ secrets.AGENT_REVIEW_APP_PRIVATE_KEY != '' }}"
  )
  const empty = runStep(check, {HAS_KEY: 'false'})
  expect(empty.exitCode).toBe(1)
  const error = empty.stdout.toString()
  expect(error).toContain('::error::')
  expect(error).toContain(
    'by name from an org, repository or environment secret'
  )
  expect(error).toContain('secrets: inherit')
  expect(runStep(check, {HAS_KEY: 'true'}).exitCode).toBe(0)
})

test('each caller in the post workflow header grants what the post job asks for, passes only declared inputs, and the environment caller passes the key by name', () => {
  const [header = ''] = readFileSync(
    join(repoRoot, '.github/workflows/agent-review-post.yml'),
    'utf8'
  ).split('\nname:')
  const callers = header
    .split('\n#\n')
    .filter(block => block.startsWith('#   '))
    .map(
      block =>
        Schema.decodeUnknownSync(Schema.Struct({jobs: Workflow.fields.jobs}))(
          Bun.YAML.parse(block.replaceAll(/^# {3}/gm, ''))
        ).jobs
    )
  expect(callers).toHaveLength(2)
  const declared = Object.keys(post.on.workflow_call.inputs)
  for (const caller of callers) {
    expect(caller.post?.permissions).toEqual(postJob?.permissions)
    for (const input of Object.keys(caller.post?.with ?? {})) {
      expect(declared).toContain(input)
    }
  }
  expect(callers.map(caller => caller.post?.secrets)).toEqual([
    // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
    {AGENT_REVIEW_APP_PRIVATE_KEY: '${{ secrets.CRON_APP_PRIVATE_KEY }}'},
    {
      AGENT_REVIEW_APP_PRIVATE_KEY:
        '${{ secrets.AGENT_REVIEW_APP_PRIVATE_KEY }}',
    },
    // oxlint-enable no-template-curly-in-string
  ])
})
