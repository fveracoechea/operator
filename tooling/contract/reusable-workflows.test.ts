import {expect, test} from 'bun:test'

import {at, isTree, readYaml, treeOf} from './yaml.ts'

type Level = 'read' | 'write'

interface Input {
  type: 'string' | 'boolean' | 'number'
  default?: string | boolean | number
}

/**
 * What a Consumer Project's caller file passes and grants, which operator may
 * never break.
 */
interface Caller {
  path: string
  inputs: Record<string, Input>
  secrets: Record<string, {required: boolean}>
  grant: Record<string, Level>
}

const CALLERS: Caller[] = [
  {
    path: '.github/workflows/agent-review.yml',
    inputs: {
      'bot-login': {type: 'string', default: ''},
      'project-context': {type: 'string', default: ''},
      'accessibility-project-context': {type: 'string'},
      'wait-for-checks': {type: 'boolean', default: true},
      'quality-checks': {type: 'string', default: ''},
      'mutation-testing': {type: 'boolean', default: false},
      'mutation-install': {
        type: 'string',
        default: 'bun install --frozen-lockfile',
      },
      'mutation-time-limit': {type: 'number', default: 20},
    },
    secrets: {ANTHROPIC_API_KEY: {required: true}},
    grant: {
      contents: 'read',
      'pull-requests': 'read',
      issues: 'read',
      packages: 'read',
      checks: 'read',
    },
  },
  {
    path: '.github/workflows/agent-review-post.yml',
    inputs: {
      environment: {type: 'string', default: ''},
      'app-id': {type: 'string', default: ''},
      'review-team': {type: 'string', default: 'frontend'},
    },
    secrets: {AGENT_REVIEW_APP_PRIVATE_KEY: {required: false}},
    grant: {contents: 'read', actions: 'read', 'pull-requests': 'read'},
  },
  {
    path: '.github/workflows/adr-review.yml',
    inputs: {},
    secrets: {ANTHROPIC_API_KEY: {required: true}},
    grant: {contents: 'read'},
  },
  {
    path: '.github/workflows/adr-review-poster.yml',
    inputs: {},
    secrets: {},
    grant: {contents: 'read', 'pull-requests': 'write'},
  },
]

function call(path: string) {
  return treeOf(at(readYaml(path), 'on', 'workflow_call'))
}

function inputsOf(path: string) {
  return treeOf(call(path).inputs)
}

function secretsOf(path: string) {
  return treeOf(call(path).secrets)
}

test.each(CALLERS)(
  '$path still takes every input a caller passes, with its type and default',
  ({path, inputs}) => {
    const declared = inputsOf(path)
    const kept = Object.fromEntries(
      Object.entries(inputs).map(([name, input]) => {
        const actual = treeOf(declared[name])
        return [
          name,
          {
            type: actual.type,
            ...('default' in input && {default: actual.default}),
          },
        ]
      })
    )
    expect(kept).toEqual(inputs)
  }
)

test('the accessibility reviewer keeps its Mystique facts as the default project context', () => {
  const input = treeOf(
    inputsOf('.github/workflows/agent-review.yml')[
      'accessibility-project-context'
    ]
  )
  expect(String(input.default)).toContain('Mystique')
})

test.each(CALLERS)(
  '$path requires no input, so a caller that passes none still runs',
  ({path}) => {
    const required = Object.entries(inputsOf(path)).filter(
      ([, input]) => at(input, 'required') === true
    )
    expect(required).toEqual([])
  }
)

test.each(CALLERS)(
  '$path takes the secrets a caller passes, and requires no other',
  ({path, secrets}) => {
    const declared = secretsOf(path)
    expect(Object.keys(declared)).toEqual(
      expect.arrayContaining(Object.keys(secrets))
    )
    const kept = Object.fromEntries(
      Object.keys(secrets).map(name => [
        name,
        {required: at(declared[name], 'required') === true},
      ])
    )
    expect(kept).toEqual(secrets)
    const added = Object.keys(declared).filter(
      name => !(name in secrets) && at(declared[name], 'required') === true
    )
    expect(added).toEqual([])
  }
)

const RANK: Record<string, number> = {none: 0, read: 1, write: 2}

/**
 * The operator GitHub workflow a job calls, as a repo path, or undefined for a
 * job of steps.
 */
function calledWorkflow(job: unknown) {
  const uses = at(job, 'uses')
  if (typeof uses !== 'string') return undefined
  return /^fveracoechea\/operator\/(\.github\/workflows\/[^@]+)@/.exec(
    uses
  )?.[1]
}

/**
 * Each permission the GitHub workflow, its jobs, or an operator GitHub workflow
 * a job calls asks for beyond `grant`, since GitHub fails a called GitHub
 * workflow that asks for more than its caller grants.
 */
function beyondGrant(path: string, grant: Record<string, Level>): string[] {
  const workflow = readYaml(path)
  const jobs = Object.entries(treeOf(workflow.jobs))
  const asks = [
    {where: path, permissions: workflow.permissions},
    ...jobs.map(([name, job]) => ({
      where: `${path} job ${name}`,
      permissions: at(job, 'permissions'),
    })),
  ]
  const own = asks.flatMap(({where, permissions}) => {
    if (permissions === undefined) return []
    if (!isTree(permissions)) return [`${where}: ${String(permissions)}`]
    return Object.entries(permissions)
      .filter(
        ([scope, level]) =>
          (RANK[String(level)] ?? Infinity) >
          (RANK[grant[scope] ?? 'none'] ?? 0)
      )
      .map(([scope, level]) => `${where}: ${scope}: ${String(level)}`)
  })
  const called = jobs.flatMap(([, job]) => {
    const target = calledWorkflow(job)
    return target === undefined ? [] : beyondGrant(target, grant)
  })
  return [...own, ...called]
}

test.each(CALLERS)(
  '$path asks for no permission beyond what its caller grants',
  ({path, grant}) => {
    expect(beyondGrant(path, grant)).toEqual([])
  }
)

function jobNames(path: string) {
  return Object.values(treeOf(readYaml(path).jobs)).map(job => at(job, 'name'))
}

test('the ADR review keeps the job names that the required check is named after', () => {
  expect(jobNames('.github/workflows/adr-review.yml')).toContain(
    'Review ADR changes'
  )
  expect(jobNames('.github/workflows/adr-review-poster.yml')).toContain(
    'Post the ADR review'
  )
})
