import {describe, expect, test} from 'bun:test'

import {findingCount, findingHeads, operator, project} from './operator.ts'

describe('operator structure', () => {
  test('a clean project prints one line, and exits 0', async () => {
    const root = await project({'src/lib/a.ts': '', 'src/lib/a.test.ts': ''})
    expect(await operator(['structure', '--project', root])).toEqual({
      code: 0,
      stdout: expect.stringMatching(/^.+\n$/),
      stderr: '',
    })
  })

  test('each rule id is one finding line, sorted by file, then a count, and the run exits 2', async () => {
    const root = await project({
      'package.json': JSON.stringify({scripts: {test: 'bun test src'}}),
      'knip.json': '{}',
      'src/a.ts': '',
      'src/a.test.ts': '',
      'src/lib/tests/b.test.ts': '',
      'src/styles.css': '.card {\n}\n',
    })
    const run = await operator(['structure', '--project', root])
    expect(run.code).toBe(2)
    expect(run.stderr).toBe('')
    expect(findingHeads(run.stdout)).toEqual([
      'knip.json: tool-excludes-claude',
      'package.json: test-script-no-roots',
      'src/a.test.ts: test-outside-source-root',
      'src/lib/tests/b.test.ts: test-beside-unit',
      'src/styles.css:1: stylesheet-class-reason',
    ])
    expect(findingCount(run.stdout)).toBe(5)
  })

  test('one finding is counted as 1', async () => {
    const root = await project({'knip.json': '{}'})
    const run = await operator(['structure', '--project', root])
    expect(run.code).toBe(2)
    expect(findingCount(run.stdout)).toBe(1)
  })

  test('--project defaults to the working directory', async () => {
    const root = await project({'knip.json': '{}'})
    const run = await operator(['structure'], {cwd: root})
    expect(run.code).toBe(2)
    expect(run.stdout).toStartWith('knip.json: tool-excludes-claude')
  })

  test('--exempt, --source-root and --stylesheet win over the package.json settings', async () => {
    const root = await project({
      'package.json': JSON.stringify({
        operator: {
          structure: {
            exempt: [],
            sourceRoot: 'src',
            stylesheet: 'none.css',
          },
        },
      }),
      'app/app.css': '.card {\n}\n',
      'app/a.ts': '',
      'app/a.test.ts': '',
      'src/routes/-hub/route.test.tsx': '',
      'other/x/y.test.ts': '',
    })
    const run = await operator([
      'structure',
      '--project',
      root,
      '--stylesheet',
      'app/app.css',
      '--source-root',
      'app',
      '--exempt',
      'src/routes/**, other/**',
    ])
    expect(run.code).toBe(2)
    expect(findingHeads(run.stdout)).toEqual([
      'app/a.test.ts: test-outside-source-root',
      'app/app.css:1: stylesheet-class-reason',
    ])
  })

  test('the operator.structure settings apply when no flag is given', async () => {
    const root = await project({
      'package.json': JSON.stringify({
        operator: {
          structure: {
            exempt: ['src/routes/**'],
            sourceRoot: 'app',
            stylesheet: 'app/app.css',
          },
        },
      }),
      'app/app.css': '.card {\n}\n',
      'app/a.ts': '',
      'app/a.test.ts': '',
      'src/routes/-hub/route.test.tsx': '',
    })
    const run = await operator(['structure', '--project', root])
    expect(findingHeads(run.stdout)).toEqual([
      'app/a.test.ts: test-outside-source-root',
      'app/app.css:1: stylesheet-class-reason',
    ])
  })

  test('settings that do not decode exit 3, and print no finding', async () => {
    const root = await project({
      'package.json': JSON.stringify({operator: {structure: {exempt: 'x'}}}),
      'knip.json': '{}',
    })
    const run = await operator(['structure', '--project', root])
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
    expect(run.stderr).not.toBe('')
  })

  test('a positional is a usage error, and exits 1', async () => {
    const root = await project({'knip.json': '{}'})
    const run = await operator(['structure', 'extra'], {cwd: root})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })
})
