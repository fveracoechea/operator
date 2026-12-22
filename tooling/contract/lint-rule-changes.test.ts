import {describe, expect, test} from 'bun:test'
import {basename} from 'node:path'

import {jarvis, project} from './jarvis.ts'

describe('jarvis lint-rule-changes', () => {
  test('a project with no reviewed version is not configured: exit 3, and nothing on stdout', async () => {
    const root = await project({'package.json': '{}'})
    const run = await jarvis(['lint-rule-changes', '--project', root])
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
    expect(run.stderr).not.toBe('')
  })

  test('--project defaults to the working directory', async () => {
    const root = await project({'package.json': '{}'})
    const run = await jarvis(['lint-rule-changes'], {cwd: root})
    expect(run.code).toBe(3)
    expect(run.stdout).toBe('')
    expect(run.stderr).toContain(basename(root))
  })

  test('a positional is a usage error, and exits 1', async () => {
    const root = await project({'package.json': '{}'})
    const run = await jarvis(['lint-rule-changes', 'extra'], {cwd: root})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })
})
