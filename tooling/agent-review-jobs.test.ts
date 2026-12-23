import {describe, expect, test} from 'bun:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

import {OptInReviewer, Review} from '../src/modules/review/main.ts'
import {at} from './agent-review-jobs-fixture.ts'
import {repoRoot} from './skill-tree.ts'

type Tree = Record<string, unknown>

function yamlAt(path: string): Tree {
  const parsed: unknown = Bun.YAML.parse(
    readFileSync(join(repoRoot, path), 'utf8')
  )
  return typeof parsed === 'object' && parsed !== null ? (parsed as Tree) : {}
}

function jobsOf(path: string): Record<string, Tree> {
  const jobs = at(yamlAt(path), 'jobs')
  return typeof jobs === 'object' && jobs !== null
    ? (jobs as Record<string, Tree>)
    : {}
}

function stepsOf(job: Tree | undefined): Tree[] {
  const steps = at(job, 'steps')
  return Array.isArray(steps) ? (steps as Tree[]) : []
}

function usesOf(job: Tree | undefined, action: string) {
  return stepsOf(job).filter(step =>
    String(step.uses).startsWith(
      `fveracoechea/operator/.github/actions/${action}@`
    )
  )
}

const RECORDS_SECRET = 'AGENT_REVIEW_RECORDS_KEY'

/**
 * Whether any part of `value` names the records key: the secret, the run
 * action's input, or the variable operator reads.
 */
function namesRecordsKey(value: unknown) {
  return /RECORDS_KEY|records-key/iu.test(JSON.stringify(value) ?? '')
}

const round = jobsOf('.github/workflows/agent-review.yml')
const posting = jobsOf('.github/workflows/agent-review-post.yml')

describe('the round and post workflows keep the trust split', () => {
  test('the round has a plan job, one Reviewers job and the mutation shards, only the Reviewers job gets the model key, and no shard gets a secret', () => {
    expect(
      Object.fromEntries(
        Object.entries(round).map(([id, job]) => [id, job.name])
      )
    ).toEqual({
      plan: 'Plan the round',
      reviewers: 'Review the round',
      // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
      mutation: 'Mutation testing (shard ${{ matrix.shard }}/4)',
    })
    const secrets = Object.entries(round).flatMap(([id, job]) =>
      [...JSON.stringify(job).matchAll(/secrets\.([\w_]+)/gu)].map(
        match => `${id}: ${match[1]}`
      )
    )
    expect(secrets).toEqual([
      'plan: AGENT_REVIEW_RECORDS_KEY',
      'reviewers: ANTHROPIC_API_KEY',
      'reviewers: AGENT_REVIEW_RECORDS_KEY',
    ])
  })

  test('the records key is an optional secret of both workflows, and reaches only the run of the plan, Reviewers and post jobs', () => {
    const files = [
      '.github/workflows/agent-review.yml',
      '.github/workflows/agent-review-post.yml',
    ]
    expect(
      files.map(path =>
        at(yamlAt(path), 'on', 'workflow_call', 'secrets', RECORDS_SECRET)
      )
    ).toEqual([
      expect.objectContaining({required: false}),
      expect.objectContaining({required: false}),
    ])
    const given = Object.entries({...round, ...posting}).flatMap(([id, job]) =>
      stepsOf(job)
        .filter(step => namesRecordsKey(step))
        .map(step => [id, step.uses, step.with])
    )
    const FROM_SECRET = `\${{ secrets.${RECORDS_SECRET} }}`
    expect(given).toEqual(
      ['plan', 'reviewers', 'post'].map(id => [
        id,
        'fveracoechea/operator/.github/actions/agent-review-run@main',
        expect.objectContaining({'records-key': FROM_SECRET}),
      ])
    )
    const outsideSteps = files.flatMap(path => {
      const {jobs, ...workflow} = yamlAt(path)
      const beside = Object.values((jobs ?? {}) as Record<string, Tree>).map(
        job => ({...job, steps: undefined})
      )
      return [workflow.env, ...beside].filter(namesRecordsKey)
    })
    expect(outsideSteps).toEqual([])
  })

  test('no step of a mutation shard, and no action it calls, names the records key, so GitHub never sends it to the pull request’s code', () => {
    expect(namesRecordsKey(round.mutation)).toBe(false)
    const called = stepsOf(round.mutation).flatMap(step => {
      const action =
        /^fveracoechea\/operator\/(\.github\/actions\/[\w-]+)@/u.exec(
          String(step.uses)
        )?.[1]
      return action === undefined ? [] : [action]
    })
    expect(called).toEqual([
      '.github/actions/agent-review-operator',
      '.github/actions/agent-review-mutate',
      '.github/actions/agent-review-run',
    ])
    const naming = called.flatMap(action =>
      [...new Bun.Glob('**/*').scanSync({cwd: join(repoRoot, action)})]
        .map(file => join(action, file))
        .filter(file =>
          namesRecordsKey(readFileSync(join(repoRoot, file), 'utf8'))
        )
    )
    expect(naming.toSorted()).toEqual([
      '.github/actions/agent-review-run/action.yml',
      '.github/actions/agent-review-run/run.sh',
    ])
    const run = yamlAt('.github/actions/agent-review-run/action.yml')
    expect(at(run, 'inputs', 'records-key')).toEqual(
      expect.objectContaining({required: false, default: ''})
    )
    const fed = (at(run, 'runs', 'steps') as Tree[]).flatMap(step =>
      Object.entries((step.env ?? {}) as Tree).filter(([name, value]) =>
        namesRecordsKey([name, value])
      )
    )
    // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
    expect(fed).toEqual([['OPERATOR_RECORDS_KEY', '${{ inputs.records-key }}']])
  })

  test('no job of the round can write, and only the post job mints an App token', () => {
    const writes = Object.entries({...round, ...posting}).flatMap(([id, job]) =>
      Object.entries((job.permissions ?? {}) as Tree).flatMap(
        ([scope, level]) => (level === 'read' ? [] : [`${id}: ${scope}`])
      )
    )
    expect(writes).toEqual([])
    const mints = Object.entries({...round, ...posting}).flatMap(([id, job]) =>
      stepsOf(job)
        .filter(step =>
          String(step.uses).startsWith('actions/create-github-app-token@')
        )
        .map(() => id)
    )
    expect(mints).toEqual(['post'])
  })

  test('each job runs its Steps, and every job but the post job hands the rest on', () => {
    const runs = Object.fromEntries(
      Object.entries({...round, ...posting}).map(([id, job]) => {
        const [step] = usesOf(job, 'agent-review-run')
        const given = (step?.with ?? {}) as Tree
        return [id, [given.steps, given['hand-off'], given.shard]]
      })
    )
    expect(runs).toEqual({
      plan: [
        'snapshot,gate,pull-state,plan,mutation-timings',
        'true',
        undefined,
      ],
      reviewers: [
        [...Review.roster.map(({id}) => id), ...OptInReviewer.literals].join(
          ','
        ),
        'true',
        undefined,
      ],
      // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
      mutation: ['verify,mutation-shard', 'true', '${{ matrix.shard }}/4'],
      post: ['verify,mutation,conclude,publish', undefined, '1/4'],
    })
  })

  test('only the plan and Reviewers artifacts reach the folder a job replays from, and the post job admits only mutation-shard records from the shards', () => {
    const RECORDS = '.operator/step-records'
    const downloads = Object.entries({...round, ...posting}).flatMap(
      ([id, job]) =>
        stepsOf(job)
          .filter(step =>
            String(step.uses).startsWith('actions/download-artifact@')
          )
          .map(step => {
            const given = (step.with ?? {}) as Tree
            return {id, from: given.name ?? given.pattern, path: given.path}
          })
    )
    expect(
      downloads
        .filter(({path}) => String(path).includes('.operator'))
        .map(({id, from, path}) => [id, from, path])
    ).toEqual([
      ['reviewers', 'agent-review-records-plan', RECORDS],
      ['reviewers', 'agent-review-records-reviewers', RECORDS],
      ['mutation', 'agent-review-records-plan', RECORDS],
      ['post', 'agent-review-records-plan', RECORDS],
      ['post', 'agent-review-records-reviewers', RECORDS],
    ])
    // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
    const SHARDS = '${{ runner.temp }}/agent-review-mutation-records'
    expect(
      downloads
        .filter(({from}) => String(from).includes('mutation'))
        .map(({id, from, path}) => [id, from, path])
    ).toEqual([['post', 'agent-review-records-mutation-*', SHARDS]])
    const admits = Object.fromEntries(
      Object.entries({...round, ...posting}).map(([id, job]) => [
        id,
        at(usesOf(job, 'agent-review-run')[0], 'with', 'admit'),
      ])
    )
    expect(admits).toEqual({
      plan: undefined,
      reviewers: undefined,
      mutation: undefined,
      post: `mutation-shard=${SHARDS}`,
    })
    const uploads = Object.entries(round).flatMap(([id, job]) =>
      stepsOf(job)
        .filter(step =>
          String(step.uses).startsWith('actions/upload-artifact@')
        )
        .map(step => `${id}: ${String(at(step, 'with', 'name'))}`)
    )
    expect(uploads).toEqual([
      'plan: agent-review-plan',
      'plan: agent-review-records-plan',
      'reviewers: agent-review-records-reviewers',
      'mutation: agent-review-records-mutation-${{ matrix.shard }}',
    ])
    // oxlint-enable no-template-curly-in-string
    const caches = Object.entries(round).flatMap(([id, job]) =>
      stepsOf(job)
        .filter(
          step =>
            String(step.uses).startsWith('actions/cache/save@') &&
            at(step, 'with', 'path') === RECORDS
        )
        .map(() => id)
    )
    expect(caches).toEqual(['plan', 'reviewers'])
  })

  test('every later job installs from JSR the release the plan recorded, with no token', () => {
    const installs = Object.fromEntries(
      Object.entries({...round, ...posting}).map(([id, job]) => {
        const [step] = usesOf(job, 'agent-review-operator')
        return [id, step?.with]
      })
    )
    expect(installs).toEqual({
      plan: undefined,
      // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
      reviewers: {version: '${{ needs.plan.outputs.operator }}'},
      mutation: {version: '${{ needs.plan.outputs.operator }}'},
      post: {version: '${{ steps.post.outputs.version }}'},
      // oxlint-enable no-template-curly-in-string
    })
    const action = yamlAt('.github/actions/agent-review-operator/action.yml')
    expect(Object.keys((action.inputs ?? {}) as Tree)).toEqual(['version'])
  })

  test('no job of the round or the post job reads GitHub Packages', () => {
    const scopes = Object.entries({...round, ...posting}).flatMap(([id, job]) =>
      Object.keys((job.permissions ?? {}) as Tree)
        .filter(scope => scope === 'packages')
        .map(() => id)
    )
    expect(scopes).toEqual([])
    const mutate = yamlAt('.github/actions/agent-review-mutate/action.yml')
    expect(JSON.stringify(mutate)).not.toContain('npm.pkg.github.com')
  })

  test('the post job checks out the reviewed commit from the event, and approves only on the variable and the default branch', () => {
    const steps = stepsOf(posting.post)
    const checkoutStep = steps.find(step =>
      String(step.uses).startsWith('actions/checkout@')
    )
    expect(checkoutStep?.with).toEqual({
      // oxlint-disable-next-line no-template-curly-in-string -- a GitHub expression, not a JS template
      ref: '${{ env.HEAD_SHA }}',
      'fetch-depth': 0,
      'persist-credentials': false,
    })
    // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
    expect(String(at(posting.post, 'env', 'HEAD_SHA'))).toBe(
      '${{ github.event.workflow_run.head_sha }}'
    )
    const [decide] = usesOf(posting.post, 'agent-review-post')
    expect(at(decide, 'with', 'approval')).toBe(
      "${{ vars.AGENT_REVIEW_APPROVAL == 'on' && github.ref == format('refs/heads/{0}', github.event.repository.default_branch) }}"
    )
    // oxlint-enable no-template-curly-in-string
  })

  test("the post job passes the round run's attempt from the event, so a re-run of the round's failed jobs posts the held Round", () => {
    const [decide] = usesOf(posting.post, 'agent-review-post')
    // oxlint-disable no-template-curly-in-string -- GitHub expressions, not JS templates
    expect(String(at(posting.post, 'env', 'ROUND_ATTEMPT'))).toBe(
      '${{ github.event.workflow_run.run_attempt }}'
    )
    expect(at(decide, 'with', 'round-attempt')).toBe('${{ env.ROUND_ATTEMPT }}')
    // oxlint-enable no-template-curly-in-string
  })

  test('the round caller in the header grants every permission a job of the round asks for', () => {
    const [header = ''] = readFileSync(
      join(repoRoot, '.github/workflows/agent-review.yml'),
      'utf8'
    ).split('\nname:')
    const caller = header
      .split('\n#\n')
      .find(block => block.startsWith('#   name: Agent review'))
    const granted = at(
      Bun.YAML.parse((caller ?? '').replaceAll(/^# {3}/gmu, '')),
      'jobs',
      'round',
      'permissions'
    )
    const asked = Object.entries(round).flatMap(([id, job]) =>
      Object.keys((job.permissions ?? {}) as Tree).map(scope => [id, scope])
    )
    expect(
      asked.filter(([, scope]) => at(granted, scope ?? '') === undefined)
    ).toEqual([])
  })
})
