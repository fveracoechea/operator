import {describe, expect, test} from 'bun:test'

import {manifest, operator} from './operator.ts'

/**
 * The public Commands, where `workflow` is new in the rebuild (ADR-0017) and
 * public from its first release.
 */
const COMMANDS = [
  'claude-hooks',
  'code-style',
  'herdr',
  'lint-drift',
  'lint-rule-changes',
  'mutate',
  'structure',
  'workflow',
]

describe('the operator bin', () => {
  test('--version and -v print the package version alone, and exit 0', async () => {
    const {version} = await manifest()
    const long = await operator(['--version'])
    const short = await operator(['-v'])
    expect(long).toEqual({code: 0, stdout: `${version}\n`, stderr: ''})
    expect(short).toEqual(long)
  })

  test('no argument and --help both exit 0', async () => {
    expect((await operator([])).code).toBe(0)
    expect((await operator(['--help'])).code).toBe(0)
    expect((await operator(['-h'])).code).toBe(0)
  })

  test('an unknown Command exits 1 and says so on stderr', async () => {
    const run = await operator(['no-such-command'])
    expect(run.code).toBe(1)
    expect(run.stderr).not.toBe('')
  })

  test.each(COMMANDS)('%s is a Command, so its --help exits 0', async name => {
    const run = await operator([name, '--help'])
    expect(run.code).toBe(0)
    expect(run.stdout).not.toBe('')
  })

  test.each(COMMANDS)(
    '%s exits 1 on an unknown flag, and runs nothing',
    async name => {
      const run = await operator([name, '--no-such-flag'])
      expect(run.code).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).not.toBe('')
    }
  )
})
