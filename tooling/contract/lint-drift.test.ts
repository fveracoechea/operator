import {describe, expect, test} from 'bun:test'

import {operator, printed, project} from './operator.ts'

function lock(version: string) {
  return `{"packages": {"oxlint": ["oxlint@${version}", "", {}, "x"],},}`
}

/** How many reports a run printed, each under its own Markdown heading. */
function reports(stdout: string) {
  return printed(stdout).filter(line => line.startsWith('## ')).length
}

function reviewed(installed: string, version: string) {
  return project({
    'bun.lock': lock(installed),
    'package.json': JSON.stringify({'reviewed-oxlint-version': version}),
  })
}

describe('operator lint-drift', () => {
  test('in sync prints one line naming the three versions, and exits 0', async () => {
    const root = await reviewed('1.83.0', '1.83.0')
    const run = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.84.0',
    ])
    expect(run.code).toBe(0)
    expect(run.stderr).toBe('')
    const [line = '', ...rest] = printed(run.stdout)
    expect(rest).toEqual([])
    expect(line.match(/\d+\.\d+\.\d+/g)?.toSorted()).toEqual([
      '1.83.0',
      '1.83.0',
      '1.84.0',
    ])
  })

  test('an unreviewed bump is drift: the fail report, and exit 4', async () => {
    const root = await reviewed('1.83.0', '1.80.0')
    const run = await operator(['lint-drift', '--latest', '1.83.0'], {
      cwd: root,
    })
    expect(run.code).toBe(4)
    expect(reports(run.stdout)).toBe(1)
  })

  test('a registry past --minor-threshold minors is behind: the warn report, and exit 5', async () => {
    const root = await reviewed('1.83.0', '1.83.0')
    const run = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.87.0',
      '--minor-threshold',
      '3',
    ])
    expect(run.code).toBe(5)
    expect(reports(run.stdout)).toBe(1)
  })

  test('--minor-threshold defaults to 5 minors', async () => {
    const root = await reviewed('1.83.0', '1.83.0')
    const within = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.87.0',
    ])
    const past = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.88.0',
    ])
    expect([within.code, past.code]).toEqual([0, 5])
  })

  test('drift and behind together print both reports, and exit 4', async () => {
    const root = await reviewed('1.83.0', '1.80.0')
    const run = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.95.0',
    ])
    expect(run.code).toBe(4)
    expect(reports(run.stdout)).toBe(2)
  })

  test('a project with no reviewed version is not configured, and exits 3', async () => {
    const root = await project({'bun.lock': lock('1.83.0')})
    const run = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.83.0',
    ])
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
  })

  test('a project with no bun.lock is not configured, and exits 3', async () => {
    const root = await project({
      'package.json': JSON.stringify({'reviewed-oxlint-version': '1.83.0'}),
    })
    const run = await operator([
      'lint-drift',
      '--project',
      root,
      '--latest',
      '1.83.0',
    ])
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
  })

  test('a registry it cannot ask exits 2', async () => {
    const root = await reviewed('1.83.0', '1.83.0')
    using registry = Bun.serve({
      port: 0,
      fetch: () => new Response('down', {status: 503}),
    })
    const run = await operator(['lint-drift', '--project', root], {
      env: {
        ...process.env,
        BUN_CONFIG_REGISTRY: registry.url.href,
        NPM_CONFIG_REGISTRY: registry.url.href,
      },
    })
    expect(run.code).toBe(2)
    expect(run.stdout).toBe('')
  })

  test('a threshold that is not a number is a usage error, and exits 1', async () => {
    const root = await reviewed('1.83.0', '1.83.0')
    const run = await operator(['lint-drift', '--minor-threshold', 'five'], {
      cwd: root,
    })
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })
})
