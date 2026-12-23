import {describe, expect, test} from 'bun:test'
import {Schema} from 'effect'

import {PackageRoot} from '../../src/lib/package-root.ts'

const Step = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  if: Schema.optionalKey(Schema.String),
  uses: Schema.optionalKey(Schema.String),
  run: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  with: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
})
type Step = typeof Step.Type

const Job = Schema.Struct({
  if: Schema.optionalKey(Schema.String),
  strategy: Schema.optionalKey(Schema.Unknown),
  steps: Schema.Array(Step),
})

const GithubWorkflow = Schema.Struct({
  on: Schema.Struct({
    pull_request: Schema.Struct({
      types: Schema.Array(Schema.String),
      paths: Schema.Array(Schema.String),
    }),
  }),
  concurrency: Schema.Struct({group: Schema.String}),
  jobs: Schema.Record(Schema.String, Job),
})

const text = await Bun.file(
  `${PackageRoot.path}/.github/workflows/opinion-fixtures.yml`
).text()
const workflow = Schema.decodeUnknownSync(GithubWorkflow)(Bun.YAML.parse(text))
const jobs = Object.values(workflow.jobs)
const [job] = jobs
const steps = job?.steps ?? []

function stepUsing(action: string) {
  return steps.find(({uses}) => uses?.startsWith(action))
}

function indexOf(step: Step | undefined) {
  return step === undefined ? -1 : steps.indexOf(step)
}

/** A GitHub expression as the workflow file writes it. */
function gh(expression: string) {
  return `\${{ ${expression} }}`
}

/** This job attempt of this run, which names its run folder and its cache. */
const ATTEMPT = `${gh('github.run_id')}-${gh('github.run_attempt')}`

const run = steps.find(({run: script}) =>
  script?.includes('tooling/opinion-fixtures/main.ts')
)

describe('.github/workflows/opinion-fixtures.yml', () => {
  test('runs only on its label, from a branch of this repo, since each run calls the model', () => {
    expect(workflow.on.pull_request.types).toEqual(['labeled'])
    expect(job?.if).toContain("github.event.label.name == 'opinion-fixtures'")
    expect(job?.if).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository'
    )
    expect(workflow.concurrency.group).toContain('github.event.label.name')
  })

  test('watches the Reviewer agent files, the skills they load and the Reviewer Step code', () => {
    expect(workflow.on.pull_request.paths).toEqual([
      'opencode/agents/*-reviewer.md',
      'skills/**',
      'src/modules/review/**',
      'src/modules/agent-host/**',
      'src/modules/domain-specific-agents/**',
      'tooling/opinion-fixtures/**',
      '.github/actions/sync-skills/**',
      '.github/workflows/opinion-fixtures.yml',
    ])
  })

  test('runs the whole smoke set in one job, with the model key and a run id per job attempt', () => {
    expect(jobs).toHaveLength(1)
    expect(job?.strategy).toBeUndefined()
    expect(run?.run).toBe(
      'bun run tooling/opinion-fixtures/main.ts --run-id "$RUN_ID"'
    )
    expect(run?.env).toEqual({
      ANTHROPIC_API_KEY: gh('secrets.ANTHROPIC_API_KEY'),
      RUN_ID: ATTEMPT,
    })
  })

  test('restores the Step Records of earlier attempts of this run, so a rerun replays every finished attempt', () => {
    const restore = stepUsing('actions/cache/restore@')
    const save = stepUsing('actions/cache/save@')
    expect(restore?.with).toEqual({
      path: '.operator/step-records',
      key: `opinion-fixtures-${ATTEMPT}`,
      'restore-keys': `opinion-fixtures-${gh('github.run_id')}-`,
    })
    expect(save?.with).toEqual({
      path: '.operator/step-records',
      key: `opinion-fixtures-${ATTEMPT}`,
    })
    expect(save?.if).toBe('!cancelled()')
    expect(indexOf(restore)).toBeLessThan(indexOf(run))
    expect(indexOf(save)).toBeGreaterThan(indexOf(run))
  })

  test('writes the report to the job summary and uploads the run folder, also when a fixture fails', () => {
    const summary = steps.find(({run: script}) =>
      script?.includes('GITHUB_STEP_SUMMARY')
    )
    const upload = stepUsing('actions/upload-artifact@')
    expect(summary?.if).toBe('!cancelled()')
    expect(summary?.env).toEqual({
      REPORT: `.operator/runs/${ATTEMPT}/report.md`,
    })
    expect(upload?.if).toBe('!cancelled()')
    expect(String(upload?.with?.path).split('\n').filter(Boolean)).toEqual([
      `.operator/runs/${ATTEMPT}`,
      '.operator/step-records',
      '.operator/agent-sessions',
    ])
  })
})
