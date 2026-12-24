import type {Script} from './agent-review-jobs-fixture.ts'

import {describe, expect, test} from 'bun:test'
import {Option} from 'effect'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import {dirname, join} from 'node:path'

import {Review} from '../src/modules/review/main.ts'
import {
  at,
  checkout,
  fakes,
  runScript,
  temp,
} from './agent-review-jobs-fixture.ts'
import {repoRoot} from './skill-tree.ts'

/**
 * The file the run script reads to tell that an operator release signs Step
 * Records.
 */
const SIGNING = 'src/modules/workflow/signature.ts'

/** The package.json JSR's npm registry ships, which has no bin. */
const JSR_MANIFEST = JSON.stringify({
  name: '@jsr/fveracoechea__operator',
  version: '1.2.3',
})

describe('a job runs its Steps of the Workflow', () => {
  function release(files: Record<string, string>, exit: number) {
    const root = temp('operator-release-')
    writeFileSync(join(root, 'package.json'), JSR_MANIFEST)
    mkdirSync(dirname(join(root, SIGNING)), {recursive: true})
    const writes = Object.entries(files).map(
      ([name, text]) =>
        `printf '%s\\n' '${text}' > ".operator/runs/$RUN_ID/${name}"`
    )
    const bin = fakes({
      bun: [
        'printf "%s\\n" "$@" > "$RUNNER_TEMP/argv"',
        'printf "%s" "$HOME" > "$RUNNER_TEMP/home"',
        'printf "%s" "${OPERATOR_RECORDS_KEY:-}" > "$RUNNER_TEMP/records-key"',
        'mkdir -p ".operator/runs/$RUN_ID"',
        ...writes,
        `exit ${exit}`,
      ].join('\n'),
    })
    return {root, bin}
  }

  const ENV = {
    INPUT: '{"target":{"_tag":"PullRequest","number":7}}',
    STEPS: 'snapshot,plan',
    HAND_OFF: 'true',
    SHARD: '2/4',
    RUN_ID: 'plan',
    GH_TOKEN: '',
    ANTHROPIC_API_KEY: '',
    OPERATOR_RECORDS_KEY: '',
  }

  const RECORDS_KEY = 'f'.repeat(64)

  interface RunInput {
    files: Record<string, string>
    exit: number
    cwd?: string
    env?: Record<string, string>
    signs?: boolean
  }

  function run(input: RunInput) {
    const {root, bin} = release(input.files, input.exit)
    if (input.signs === true)
      writeFileSync(
        join(root, SIGNING),
        "Config.Redacted('OPERATOR_RECORDS_KEY')\n"
      )
    return runScript({
      script: '.github/actions/agent-review-run/run.sh',
      cwd: input.cwd ?? temp('operator-checkout-'),
      bin,
      env: {...ENV, OPERATOR_ROOT: root, ...input.env},
    }).then(result => ({...result, root}))
  }

  test('it runs the bin with the ci Profile, the selection, the hand-off and the shard, under an empty HOME and no bunfig from the checkout', async () => {
    const result = await run({files: {}, exit: 0})
    expect(result.exitCode).toBe(0)
    expect(result.outputs).toEqual({stopped: 'false'})
    expect(readFileSync(join(result.temp, 'argv'), 'utf8').split('\n')).toEqual(
      [
        '--no-env-file',
        `--config=${result.temp}/agent-review-bunfig.toml`,
        `${result.root}/src/bin.ts`,
        'workflow',
        'code-review',
        '--profile',
        'ci',
        '--input',
        ENV.INPUT,
        '--run-id',
        'plan',
        '--steps',
        'snapshot,plan',
        '--hand-off',
        '--shard',
        '2/4',
        '',
      ]
    )
    const home = readFileSync(join(result.temp, 'home'), 'utf8')
    expect(home).toBe(join(result.temp, 'agent-review-home'))
    expect(readdirSync(home)).toEqual([])
  })

  test('each line of the warnings becomes a warning annotation, and a failed run fails the job', async () => {
    const result = await run({
      files: {'warnings.txt': 'quality-checks is set as a CI input.'},
      exit: 1,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      '::warning title=Agent review::quality-checks is set as a CI input.'
    )
    expect(result.outputs).toEqual({stopped: 'false'})
  })

  test('a round that stopped before its Reviewers passes the job and says it stopped', async () => {
    const result = await run({
      files: {
        'result.json': '{"_tag":"Stopped","reason":{"_tag":"ChecksNotPassed"}}',
      },
      exit: 1,
    })
    expect(result.exitCode).toBe(0)
    expect(result.outputs).toEqual({stopped: 'true'})
    expect(result.stdout).toContain(
      '::notice title=Agent review::The round stopped before its Reviewers: {"_tag":"ChecksNotPassed"}'
    )
  })

  test('a run folder the checkout already holds fails the job before operator runs, whatever its result.json says', async () => {
    const cwd = temp('operator-checkout-')
    mkdirSync(join(cwd, '.operator/runs/plan'), {recursive: true})
    writeFileSync(
      join(cwd, '.operator/runs/plan/result.json'),
      '{"_tag":"Stopped","reason":{"_tag":"ChecksNotPassed"}}'
    )
    const result = await run({files: {}, exit: 1, cwd})
    expect(result.exitCode).toBe(1)
    expect(result.outputs).toEqual({})
    expect(result.stdout).toContain(
      '::error title=Agent review::The checkout already holds .operator/runs/plan'
    )
    expect(existsSync(join(result.temp, 'argv'))).toBe(false)
  })

  test.each(['.operator', '.operator/step-records', '.operator/runs'])(
    'a checkout that holds %s as a link fails the job before operator runs',
    async path => {
      const cwd = temp('operator-checkout-')
      const elsewhere = temp('operator-elsewhere-')
      mkdirSync(join(cwd, path, '..'), {recursive: true})
      symlinkSync(elsewhere, join(cwd, path))
      const result = await run({files: {}, exit: 0, cwd})
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain(
        `::error title=Agent review::The checkout holds ${path} as a link.`
      )
      expect(existsSync(join(result.temp, 'argv'))).toBe(false)
    }
  )

  test('with a records key the run reads it from its environment, and no argument holds it', async () => {
    const result = await run({
      files: {},
      exit: 0,
      env: {OPERATOR_RECORDS_KEY: RECORDS_KEY},
      signs: true,
    })
    expect(result.exitCode).toBe(0)
    expect(readFileSync(join(result.temp, 'records-key'), 'utf8')).toBe(
      RECORDS_KEY
    )
    expect(readFileSync(join(result.temp, 'argv'), 'utf8')).not.toContain(
      RECORDS_KEY
    )
    expect(result.stdout).not.toContain(RECORDS_KEY)
  })

  test('with a records key, an operator release from before signed records fails the job before operator runs', async () => {
    const result = await run({
      files: {},
      exit: 0,
      env: {OPERATOR_RECORDS_KEY: RECORDS_KEY},
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      "::error title=Agent review::AGENT_REVIEW_RECORDS_KEY is set, and this round's operator release is from before signed Step Records"
    )
    expect(result.stdout).not.toContain(RECORDS_KEY)
    expect(existsSync(join(result.temp, 'argv'))).toBe(false)
  })

  test('a records key shorter than 32 characters fails the job before operator runs', async () => {
    const result = await run({
      files: {},
      exit: 0,
      env: {OPERATOR_RECORDS_KEY: 'f'.repeat(31)},
      signs: true,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      '::error title=Agent review::AGENT_REVIEW_RECORDS_KEY is shorter than 32 characters.'
    )
    expect(existsSync(join(result.temp, 'argv'))).toBe(false)
  })

  test('with no records key, a release from before signed records still runs', async () => {
    const result = await run({files: {}, exit: 0})
    expect(result.exitCode).toBe(0)
    expect(readFileSync(join(result.temp, 'records-key'), 'utf8')).toBe('')
  })

  test('the post job passes the folder of untrusted records as --admit, and the other jobs pass none', async () => {
    const result = await run({
      files: {},
      exit: 0,
      env: {ADMIT: 'mutation-shard=/tmp/shards'},
    })
    const argv = readFileSync(join(result.temp, 'argv'), 'utf8').split('\n')
    expect(argv.slice(-3)).toEqual([
      '--admit',
      'mutation-shard=/tmp/shards',
      '',
    ])
  })
})

describe('a job that holds the records key', () => {
  test('this checkout is an operator release that signs, where the run script looks for it', () => {
    expect(readFileSync(join(repoRoot, SIGNING), 'utf8')).toContain(
      "Config.Redacted('OPERATOR_RECORDS_KEY')"
    )
    expect(
      readFileSync(
        join(repoRoot, '.github/actions/agent-review-run/run.sh'),
        'utf8'
      )
    ).toContain(`grep -qsF OPERATOR_RECORDS_KEY "$OPERATOR_ROOT/${SIGNING}"`)
  })
})

describe('the plan job builds the input every job of the round passes', () => {
  const pull = checkout(false)
  const DEFAULTS = {
    BOT_LOGIN: 'bot[bot]',
    PR_NUMBER: '7',
    RUN_ID: '9001',
    BASE_SHA: pull.base,
    HEAD_SHA: pull.head,
    OPERATOR_VERSION: '3.0.0',
    ACTION_ROOT: repoRoot,
    PROJECT_CONTEXT: '',
    ACCESSIBILITY_PROJECT_CONTEXT: String(
      at(
        Bun.YAML.parse(
          readFileSync(
            join(repoRoot, '.github/workflows/agent-review.yml'),
            'utf8'
          )
        ),
        'on',
        'workflow_call',
        'inputs',
        'accessibility-project-context',
        'default'
      )
    ),
    WAIT_FOR_CHECKS: 'true',
    QUALITY_CHECKS: '',
    MUTATION_TESTING: 'false',
    MUTATION_INSTALL: 'bun install --frozen-lockfile',
    MUTATION_TIME_LIMIT: '20',
  }

  function plan(env: Record<string, string>) {
    const out = join(temp('operator-plan-'), 'plan')
    return runScript({
      script: '.github/actions/agent-review-plan/input.sh',
      cwd: pull.cwd,
      env: {...DEFAULTS, OUT: out, ...env},
    }).then(result => ({...result, out}))
  }

  test('inputs left at their defaults set nothing, and the file at the base gives the mutation settings', async () => {
    const result = await plan({})
    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.outputs.input ?? '')).toEqual({
      target: {_tag: 'PullRequest', number: 7},
      round: {run: 9001, bot: 'bot[bot]', approval: false},
    })
    expect(result.outputs.mutation).toBe('true')
    expect(result.outputs['mutation-install']).toBe('bun i')
    expect(readFileSync(join(result.out, 'input.json'), 'utf8')).toBe(
      `${result.outputs.input}\n`
    )
    expect(readFileSync(join(result.out, 'operator-version'), 'utf8')).toBe(
      '3.0.0\n'
    )
  })

  test('each input set to other than its default is a CI setting, which wins over the file', async () => {
    const result = await plan({
      PROJECT_CONTEXT: 'A shop.\nIt sells "shoes".',
      ACCESSIBILITY_PROJECT_CONTEXT: 'Raw HTML only.',
      WAIT_FOR_CHECKS: 'false',
      QUALITY_CHECKS: ' Lint, Format ,,Typecheck',
      MUTATION_TESTING: 'true',
      MUTATION_INSTALL: 'pnpm install',
      MUTATION_TIME_LIMIT: '12',
    })
    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.outputs.input ?? '').ci).toEqual({
      'project-context': 'A shop.\nIt sells "shoes".',
      'accessibility-project-context': 'Raw HTML only.',
      'wait-for-checks': false,
      'quality-checks': ['Lint', 'Format', 'Typecheck'],
      'mutation-testing': true,
      'mutation-install': 'pnpm install',
      'mutation-time-limit': 12,
    })
    expect(result.outputs['mutation-install']).toBe('pnpm install')
  })

  test("it runs none of the pull request's code: no bunfig preload and no .env from the checkout", async () => {
    const hostile = checkout(false)
    const pwned = join(temp('operator-pwned-'), 'pwned')
    writeFileSync(join(hostile.cwd, 'bunfig.toml'), 'preload = ["./evil.ts"]\n')
    writeFileSync(
      join(hostile.cwd, 'evil.ts'),
      `await Bun.write(${JSON.stringify(pwned)}, 'ran')\n`
    )
    writeFileSync(join(hostile.cwd, '.env'), 'ACTION_ROOT=/nowhere\n')
    const out = join(temp('operator-plan-'), 'plan')
    const result = await runScript({
      script: '.github/actions/agent-review-plan/input.sh',
      cwd: hostile.cwd,
      env: {
        ...DEFAULTS,
        BASE_SHA: hostile.base,
        HEAD_SHA: hostile.head,
        OUT: out,
      },
    })
    expect(result.exitCode).toBe(0)
    expect(existsSync(pwned)).toBe(false)
  })

  test('a round with no bot login fails, and says which login to set', async () => {
    const result = await plan({BOT_LOGIN: ''})
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain('::error::bot-login is empty.')
    expect(result.outputs).toEqual({})
  })
})

describe('the post job decides what a round posts', () => {
  const PLANNED = {
    target: {_tag: 'PullRequest', number: 99},
    round: {run: 1, bot: 'bot[bot]', approval: true, team: 'evil/team'},
    ci: {'wait-for-checks': false},
  }

  function planDir(planned: unknown) {
    const dir = temp('operator-plan-artifact-')
    writeFileSync(join(dir, 'input.json'), JSON.stringify(planned))
    writeFileSync(join(dir, 'operator-version'), '3.0.0\n')
    return dir
  }

  const gh = fakes({
    // oxlint-disable no-template-curly-in-string -- bash parameter expansions, not JS templates
    gh: [
      'printf "%s" "$*" | tr "\\n" " " >> "$RUNNER_TEMP/gh.log"',
      'printf "\\n" >> "$RUNNER_TEMP/gh.log"',
      'for arg in "$@"; do case "$arg" in body=*) printf "%s" "${arg#body=}" > "$RUNNER_TEMP/body.md";; esac; done',
      'if [[ "$*" == *"--paginate"* ]]; then printf "%s" "${GH_REVIEWS:-}"; fi',
    ].join('\n'),
    // oxlint-enable no-template-curly-in-string
  })

  interface PostInput {
    pull: ReturnType<typeof checkout>
    plan?: string
    env?: Record<string, string>
  }

  function post(input: PostInput) {
    const {pull, env = {}} = input
    return runScript({
      script: '.github/actions/agent-review-post/publish.sh',
      cwd: pull.cwd,
      bin: gh,
      env: {
        GH_TOKEN: 'app-token',
        BOT_LOGIN: 'bot[bot]',
        PR_NUMBER: '7',
        HEAD_SHA: pull.head,
        BASE_SHA: pull.base,
        DEFAULT_BRANCH: 'main',
        ROUND_WORKFLOW: '.github/workflows/agent-review.yml',
        ROUND_RUN_ID: '9001',
        ROUND_ATTEMPT: '2',
        APPROVAL: 'false',
        REVIEW_TEAM: 'frontend',
        TEAM_OWNER: 'acme',
        PLAN_DIR: input.plan ?? planDir(PLANNED),
        ...env,
      },
    })
  }

  function logged(result: Script) {
    const path = join(result.temp, 'gh.log')
    return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []
  }

  test('the round posts with the pull request, the run, its attempt, the App and the approval from the event, and only the CI settings from the plan', async () => {
    const result = await post({pull: checkout(false)})
    expect(result.exitCode).toBe(0)
    expect(result.outputs.run).toBe('true')
    expect(result.outputs.version).toBe('3.0.0')
    expect(JSON.parse(result.outputs.input ?? '')).toEqual({
      target: {_tag: 'PullRequest', number: 7},
      round: {
        run: 9001,
        bot: 'bot[bot]',
        approval: false,
        attempt: 2,
        team: 'acme/frontend',
      },
      ci: {'wait-for-checks': false},
    })
    expect(logged(result)).toEqual([])
  })

  test('an attempt that is not a positive whole number fails', async () => {
    const result = await post({
      pull: checkout(false),
      env: {ROUND_ATTEMPT: 'x'},
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      "::error title=Agent review::The round's attempt, 'x', is not a positive whole number."
    )
  })

  test('no plan means no round ran, and nothing posts', async () => {
    const result = await post({
      pull: checkout(false),
      plan: temp('operator-no-plan-'),
    })
    expect(result.exitCode).toBe(0)
    expect(result.outputs).toEqual({run: 'false'})
    expect(logged(result)).toEqual([])
  })

  test('a round planned as another login than the App fails', async () => {
    const result = await post({
      pull: checkout(false),
      env: {BOT_LOGIN: 'other[bot]'},
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain(
      "::error title=Agent review::The round planned as 'bot[bot]', but the App posts as other[bot]."
    )
  })

  test('a pull request that changes its round workflow is not posted: one refusal per head, needs-human and the review team', async () => {
    const pull = checkout(true)
    const result = await post({pull})
    expect(result.exitCode).toBe(0)
    expect(result.outputs).toEqual({run: 'false'})
    const calls = logged(result)
    expect(calls[0]).toContain('pulls/7/reviews --jq')
    expect(calls.slice(1)).toEqual([
      expect.stringContaining(
        `api --method POST repos/{owner}/{repo}/pulls/7/reviews -f event=COMMENT -f commit_id=${pull.head} -f body=`
      ),
      'api --method POST repos/{owner}/{repo}/issues/7/labels -f labels[]=needs-human',
      'api --method POST repos/{owner}/{repo}/pulls/7/requested_reviewers -f team_reviewers[]=frontend',
    ])
    const body = readFileSync(join(result.temp, 'body.md'), 'utf8')
    expect(body).toContain(
      'changes its round workflow, `.github/workflows/agent-review.yml`, so the round is not posted. A person reviews it. @acme/frontend, please review it.'
    )
    const refusal = Review.readRefusalMarker(body)
    expect(String(Option.getOrThrow(refusal).commit)).toBe(pull.head)

    const again = await post({pull, env: {GH_REVIEWS: body}})
    expect(logged(again).filter(call => call.includes('/reviews -f'))).toEqual(
      []
    )
  })
})
