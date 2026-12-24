import {describe, expect, test} from 'bun:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {at, githubFiles, listOf, readYaml, ROOT, treeOf} from './yaml.ts'

/**
 * A `operator` call that runs Domain-specific Agents, by the bin, `$OPERATOR`
 * or the entry file.
 */
const AGENT_CALL =
  /(?:\boperator|\bOPERATOR|cli\.ts)\}?["']?\s+(?:workflow\s+["']?\$?\{?[A-Za-z_][\w-]*|lint-rule-changes)\b/u

const CI_PROFILE = /\s--profile(?:\s+|=)["']?ci["']?(?:\s|$)/u

/** Every `run:` script of a GitHub workflow's jobs or a composite action. */
function scriptsOf(file: Record<string, unknown>) {
  const jobs = Object.values(treeOf(file.jobs))
  const steps = [
    ...jobs.flatMap(job => listOf(at(job, 'steps'))),
    ...listOf(at(file, 'runs', 'steps')),
  ]
  return steps.flatMap(step => {
    const run = at(step, 'run')
    return typeof run === 'string' ? [run] : []
  })
}

/** Each shell command in `script`, with its backslash line continuations joined. */
function commandsOf(script: string) {
  return script
    .replaceAll(/\\\r?\n/gu, ' ')
    .split(/\r?\n/u)
    .map(line => line.trim().replaceAll(/\s+/gu, ' '))
}

/** The commands in `script` that run Domain-specific Agents. */
function agentCalls(script: string) {
  return commandsOf(script).filter(command => AGENT_CALL.test(command))
}

/**
 * The commands in `script` that run Domain-specific Agents without
 * `--profile ci`.
 */
function missingProfile(script: string) {
  return agentCalls(script).filter(command => !CI_PROFILE.test(`${command} `))
}

/** Every shell script beside an operator action. */
function actionScripts() {
  return [
    ...new Bun.Glob('.github/actions/**/*.sh').scanSync({cwd: ROOT, dot: true}),
  ].sort()
}

describe('--profile ci in GitHub workflows and actions', () => {
  test.each(githubFiles())(
    '%s runs every Domain-specific Agent under the ci Profile',
    path => {
      expect(scriptsOf(readYaml(path)).flatMap(missingProfile)).toEqual([])
    }
  )

  test.each(actionScripts())(
    '%s runs every Domain-specific Agent under the ci Profile',
    path => {
      const script = readFileSync(join(ROOT, path), 'utf8')
      expect(missingProfile(script)).toEqual([])
    }
  )

  test('the code-review run script and the oxlint-drift action call operator, so the checks above cover them', () => {
    const drift = scriptsOf(readYaml('.github/actions/oxlint-drift/action.yml'))
    const run = readFileSync(
      join(ROOT, '.github/actions/agent-review-run/run.sh'),
      'utf8'
    )
    expect(drift.flatMap(agentCalls).length).toBeGreaterThan(0)
    expect(agentCalls(run).length).toBeGreaterThan(0)
  })

  test('the oxlint-drift action never replays a Step Record the pull request commits', () => {
    const calls = scriptsOf(readYaml('.github/actions/oxlint-drift/action.yml'))
      .flatMap(script => script.replaceAll('\\\n', ' ').split('\n'))
      .filter(line => AGENT_CALL.test(line))
    expect(calls).toHaveLength(1)
    expect(calls.join('\n')).toMatch(/--records[\s=]fresh\b/u)
  })

  test('finds a workflow or lint-rule-changes call without the flag', () => {
    const file = Bun.YAML.parse(`
runs:
  using: composite
  steps:
    - run: |
        bun run src/cli.ts lint-rule-changes --project "$GITHUB_WORKSPACE" \\
          | tee -a out.md
    - run: operator workflow code-review --records strict
    - run: bun run src/cli.ts lint-drift --project .
    - run: operator workflow code-review --profile ci
    - run: bun run src/cli.ts lint-rule-changes --profile=ci
`)
    expect(scriptsOf(treeOf(file)).flatMap(missingProfile)).toEqual([
      'bun run src/cli.ts lint-rule-changes --project "$GITHUB_WORKSPACE" | tee -a out.md',
      'operator workflow code-review --records strict',
    ])
  })

  test.each([
    'operator workflow code-review --steps plan',
    'bun "$OPERATOR" workflow code-review --profile local --steps plan',
    'bun src/cli.ts workflow comment-cleanup --paths a.ts',
    'bun --config="$bunfig" "$OPERATOR" workflow code-review \\\n  --input "$INPUT"',
    'node_modules/.bin/operator workflow code-review --profile cicd',
    'operator workflow "$NAME" --steps plan',
    'bun "$OPERATOR" workflow $NAME --steps plan',
  ])('a call with no ci Profile fails the check: %p', script => {
    expect(missingProfile(script)).toHaveLength(1)
  })

  test.each([
    'operator workflow code-review --profile ci --steps plan',
    'bun "$OPERATOR" workflow code-review --steps plan --profile=ci',
    'bun --config="$bunfig" "$OPERATOR" workflow code-review \\\n  --profile ci --input "$INPUT"',
    'echo "run operator structure"',
  ])('a call with the ci Profile, or no agent call, passes: %p', script => {
    expect(missingProfile(script)).toEqual([])
  })
})
