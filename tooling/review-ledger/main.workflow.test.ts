import {describe, expect, test} from 'bun:test'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const PATH = '.github/workflows/review-ledger.yml'
const TEXT = readFileSync(join(ROOT, PATH), 'utf8')

interface Step {
  readonly id?: string
  readonly name?: string
  readonly if?: string
  readonly run?: string
  readonly uses?: string
  readonly with?: Readonly<Record<string, string>>
  readonly env?: Readonly<Record<string, string>>
}

interface Workflow {
  readonly on: Readonly<Record<string, unknown>>
  readonly jobs: Readonly<
    Record<string, {readonly environment?: unknown; readonly steps: Step[]}>
  >
}

function isWorkflow(value: unknown): value is Workflow {
  return (
    typeof value === 'object' &&
    value !== null &&
    'on' in value &&
    'jobs' in value
  )
}

const parsed: unknown = Bun.YAML.parse(TEXT)
if (!isWorkflow(parsed)) throw new Error(`${PATH} is not a workflow.`)
const workflow = parsed
const [job] = Object.values(workflow.jobs)
const steps = job?.steps ?? []

function stepRunning(script: string) {
  return steps.find(step => step.run?.includes(script))
}

describe('the weekly Review Ledger workflow', () => {
  test('runs only from main, on a schedule or by hand', () => {
    expect(Object.keys(workflow.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ])
    expect(job?.environment).toBeUndefined()
    expect(steps[0]?.if).toBe("github.ref != 'refs/heads/main'")
  })

  test('publishes, since a run without --publish only counts and prints', () => {
    expect(stepRunning('tooling/review-ledger/main.ts')?.run).toBe(
      'bun run tooling/review-ledger/main.ts --publish'
    )
  })

  test('never holds the poster App key, and reads and writes with the two cron App tokens', () => {
    expect(TEXT).not.toContain('AGENT_REVIEW_APP')
    const minted = steps
      .filter(step => step.uses?.startsWith('actions/create-github-app-token@'))
      .map(step => [step.id, step.with?.['private-key']])
    expect(minted).toEqual([
      // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
      ['read-token', '${{ secrets.CRON_APP_PRIVATE_KEY }}'],
      ['write-token', '${{ secrets.CRON_APP_PRIVATE_KEY }}'],
    ])
    expect(stepRunning('tooling/review-ledger/main.ts')?.env).toMatchObject({
      READ_TOKEN: '${{ steps.read-token.outputs.token }}',
      WRITE_TOKEN: '${{ steps.write-token.outputs.token }}',
      // oxlint-enable no-template-curly-in-string
    })
  })

  test('reads its repository list with the ledger parser, from a comma or a whitespace list', () => {
    const run = steps.find(step => step.id === 'repos')?.run
    expect(run).toBe('bun run tooling/review-ledger/repos-main.ts')
    for (const repos of [
      'terzo-ai/cerebro,terzo-ai/atlas',
      'terzo-ai/cerebro terzo-ai/atlas',
    ]) {
      const dir = mkdtempSync(join(tmpdir(), 'ledger-repos-'))
      const output = join(dir, 'output')
      const result = Bun.spawnSync(
        ['bun', 'run', 'tooling/review-ledger/repos-main.ts'],
        {
          cwd: ROOT,
          env: {...process.env, LEDGER_REPOS: repos, GITHUB_OUTPUT: output},
        }
      )
      expect(result.exitCode).toBe(0)
      expect(readFileSync(output, 'utf8')).toBe('names=cerebro,atlas\n')
      rmSync(dir, {recursive: true, force: true})
    }
  })

  test('refuses an empty repository list with what to set', () => {
    const result = Bun.spawnSync(
      ['bun', 'run', 'tooling/review-ledger/repos-main.ts'],
      {cwd: ROOT, env: {...process.env, LEDGER_REPOS: '', GITHUB_OUTPUT: '/x'}}
    )
    expect(result.exitCode).toBe(1)
    expect(result.stdout.toString()).toContain(
      '::error::Set the AGENT_REVIEW_LEDGER_REPOS variable'
    )
  })
})
