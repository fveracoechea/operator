import {describe, expect, test} from 'bun:test'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import {join} from 'node:path'

import {fakes, runScript, temp} from './agent-review-jobs-fixture.ts'
import {repoRoot} from './skill-tree.ts'

const SCRIPT = '.github/actions/adr-review/run.sh'

const EVENT = {
  BASE_SHA: 'b'.repeat(40),
  PR_NUMBER: '42',
  HEAD_SHA: 'a'.repeat(40),
  RUN_URL: 'https://github.com/o/r/actions/runs/1',
  SKIP_BY_DESIGN: 'false',
}

interface RunInput {
  readonly env: Record<string, string>
  readonly files?: Record<string, string>
  readonly exit?: number
  readonly runId?: string
  readonly reviewed?: string
}

/**
 * Runs the script in a fresh checkout, with a bun that records its arguments
 * and HOME, writes the run folder files the test gives, and exits with `exit`.
 */
async function run(input: RunInput) {
  const {env, files = {}, exit = 0} = input
  const cwd = temp('adr-review-checkout-')
  const folder = join(
    cwd,
    '.operator/runs',
    input.runId ?? `adr-review-${env.JOB ?? ''}`
  )
  if (input.reviewed !== undefined) {
    mkdirSync(join(cwd, '.operator/step-records'), {recursive: true})
    writeFileSync(
      join(cwd, '.operator/step-records/operator-version'),
      `${input.reviewed}\n`
    )
  }
  const writes = Object.entries(files).map(([name, text]) => {
    const source = join(temp('adr-review-file-'), name)
    writeFileSync(source, text)
    return `cp '${source}' '${folder}/${name}'`
  })
  const bin = fakes({
    bun: [
      'printf "%s\\n" "$@" > "$RUNNER_TEMP/argv"',
      'printf "%s" "$HOME" > "$RUNNER_TEMP/home"',
      `mkdir -p '${folder}'`,
      ...writes,
      `exit ${exit}`,
    ].join('\n'),
  })
  const result = await runScript({
    script: SCRIPT,
    cwd,
    bin,
    env: {OPERATOR_ROOT: '/operator', ANTHROPIC_API_KEY: '', ...EVENT, ...env},
  })
  const argv = readFileSync(join(result.temp, 'argv'), 'utf8').split('\n')
  const summary = (() => {
    try {
      return readFileSync(join(result.temp, 'summary.md'), 'utf8')
    } catch {
      return ''
    }
  })()
  return {...result, cwd, argv, summary}
}

function flag(argv: readonly string[], name: string) {
  return argv[argv.indexOf(name) + 1]
}

const INPUT = {
  target: {_tag: 'WorkingTree', base: EVENT.BASE_SHA},
  publish: {number: 42, head: EVENT.HEAD_SHA, runUrl: EVENT.RUN_URL},
}

describe('the review job', () => {
  test('runs Diff, Numbering and Judge with the ci Profile and hands Publish on, under an empty HOME and no bunfig from the checkout', async () => {
    const result = await run({
      env: {JOB: 'review', ANTHROPIC_API_KEY: 'sk-test'},
      files: {'adr-review.md': '# ADR review\n\nPasses, with 0 notes.\n'},
    })
    expect(result.exitCode).toBe(0)
    expect(result.argv).toEqual([
      '--no-env-file',
      `--config=${result.temp}/adr-review-bunfig.toml`,
      '/operator/src/cli.ts',
      'workflow',
      'adr-review',
      '--profile',
      'ci',
      '--input',
      JSON.stringify(INPUT),
      '--run-id',
      'adr-review-review',
      '--steps',
      'diff,numbering,judge',
      '--hand-off',
      '',
    ])
    const home = readFileSync(join(result.temp, 'home'), 'utf8')
    expect(home).toBe(join(result.temp, 'adr-review-home'))
    expect(readdirSync(home)).toEqual([])
    expect(result.summary).toBe('# ADR review\n\nPasses, with 0 notes.\n')
  })

  test('runs no Judge with no model key on a pull request that gets secrets, and says why', async () => {
    const result = await run({env: {JOB: 'review'}})
    expect(flag(result.argv, '--steps')).toBe('diff,numbering')
    expect(result.stdout).toContain(
      '::error title=ADR review did not run::ANTHROPIC_API_KEY is empty on a PR that gets secrets.'
    )
  })

  test('skips a fork or Dependabot pull request by design', async () => {
    const result = await run({env: {JOB: 'review', SKIP_BY_DESIGN: 'true'}})
    expect(JSON.parse(flag(result.argv, '--input') ?? '')).toEqual({
      ...INPUT,
      skip: 'The pull request comes from a fork or Dependabot, which gets no model key.',
    })
    expect(flag(result.argv, '--steps')).toBe('diff,numbering,judge')
    expect(result.stdout).not.toContain('::error')
  })
})

describe('the post job', () => {
  test('replays the review job and runs Publish on the same input', async () => {
    const review = await run({env: {JOB: 'review', ANTHROPIC_API_KEY: 'k'}})
    const post = await run({env: {JOB: 'post'}})
    expect(flag(post.argv, '--input')).toBe(flag(review.argv, '--input'))
    expect(flag(post.argv, '--steps')).toBe('publish')
    expect(post.argv).not.toContain('--hand-off')
  })

  test('fails the check on a failure, with an annotation and the summary line', async () => {
    const result = await run({
      env: {JOB: 'post'},
      files: {
        'result.json': JSON.stringify({
          outcome: {_tag: 'Fail', adrs: []},
          report: 'adr-review.md',
          published: 'created',
        }),
      },
      exit: 1,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      '::error title=ADR review::Blocking findings. See the PR comment.'
    )
    expect(result.summary).toBe('ADR review: Fail. PR comment: created.\n')
  })

  test('says why a review did not complete, on one annotation line', async () => {
    const result = await run({
      env: {JOB: 'post'},
      files: {
        'result.json': JSON.stringify({
          outcome: {_tag: 'NotRun', reason: 'No record.\nSee 100% of the log.'},
          report: 'adr-review.md',
          published: 'updated',
        }),
      },
      exit: 1,
    })
    expect(result.stdout).toContain(
      '::error title=ADR review did not run::No record.%0ASee 100%25 of the log.'
    )
  })

  test('passes with no annotation on a pass', async () => {
    const result = await run({
      env: {JOB: 'post'},
      files: {
        'result.json': JSON.stringify({
          outcome: {_tag: 'Pass', adrs: []},
          report: 'adr-review.md',
          published: 'none',
        }),
      },
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).not.toContain('::error')
    expect(result.summary).toBe('ADR review: Pass. PR comment: none.\n')
  })
})

/** An operator root that holds only the manifest of the given release. */
function operatorAt(version: string) {
  const root = temp('adr-review-operator-')
  writeFileSync(join(root, 'package.json'), JSON.stringify({version}))
  return root
}

const NOT_RUN = {
  'result.json': JSON.stringify({
    outcome: {_tag: 'NotRun', reason: 'No record.'},
    report: 'adr-review.md',
    published: 'created',
  }),
}

describe('a run in GitHub Actions', () => {
  test('names its run folder for the workflow run and attempt, which no pull request can commit ahead', async () => {
    const result = await run({
      env: {JOB: 'review', GITHUB_RUN_ID: '77', GITHUB_RUN_ATTEMPT: '2'},
      files: {'adr-review.md': '# ADR review\n'},
      runId: 'adr-review-review-77-2',
    })
    expect(flag(result.argv, '--run-id')).toBe('adr-review-review-77-2')
    expect(result.summary).toBe('# ADR review\n')
  })

  test('the review job leaves its operator release beside its Step Records', async () => {
    const result = await run({
      env: {JOB: 'review', OPERATOR_ROOT: operatorAt('3.0.0')},
    })
    expect(
      readFileSync(
        join(result.cwd, '.operator/step-records/operator-version'),
        'utf8'
      )
    ).toBe('3.0.0\n')
  })

  test('the post job says an operator release landed between the jobs when that is why it replays nothing', async () => {
    const env = {JOB: 'post', OPERATOR_ROOT: operatorAt('3.0.1')}
    const released = await run({
      env,
      files: NOT_RUN,
      exit: 1,
      reviewed: '3.0.0',
    })
    const same = await run({env, files: NOT_RUN, exit: 1, reviewed: '3.0.1'})
    const line =
      "::error title=ADR review did not run::The review job ran operator 3.0.0 and this job runs operator 3.0.1, so it cannot replay that job's Step Records. An operator release landed between the two jobs. Re-run the workflow."
    expect(released.stdout).toContain(line)
    expect(released.exitCode).toBe(1)
    expect(same.stdout).not.toContain('An operator release landed')
  })
})

test('the script runs only operator files that exist', () => {
  const named = [
    ...readFileSync(join(repoRoot, SCRIPT), 'utf8').matchAll(
      /\$OPERATOR_ROOT\/([^\s'"]+)/g
    ),
  ].map(([, path = '']) => path)
  expect(named).toEqual(['src/cli.ts', 'package.json'])
  expect(named.filter(path => !existsSync(join(repoRoot, path)))).toEqual([])
})
