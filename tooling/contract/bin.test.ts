import {describe, expect, test} from 'bun:test'

import {jarvis, manifest} from './jarvis.ts'

/**
 * The public Commands, where `workflow` is new in the rebuild (ADR-0023) and
 * public from its first release.
 */
const COMMANDS = [
  'claude-hooks',
  'code-style',
  'lint-drift',
  'lint-rule-changes',
  'mutate',
  'structure',
  'workflow',
]

describe('the jarvis bin', () => {
  test('--version and -v print the package version alone, and exit 0', async () => {
    const {version} = await manifest()
    const long = await jarvis(['--version'])
    const short = await jarvis(['-v'])
    expect(long).toEqual({code: 0, stdout: `${version}\n`, stderr: ''})
    expect(short).toEqual(long)
  })

  test('no argument and --help both exit 0', async () => {
    expect((await jarvis([])).code).toBe(0)
    expect((await jarvis(['--help'])).code).toBe(0)
    expect((await jarvis(['-h'])).code).toBe(0)
  })

  test('an unknown Command exits 1 and says so on stderr', async () => {
    const run = await jarvis(['no-such-command'])
    expect(run.code).toBe(1)
    expect(run.stderr).not.toBe('')
  })

  test.each(COMMANDS)('%s is a Command, so its --help exits 0', async name => {
    const run = await jarvis([name, '--help'])
    expect(run.code).toBe(0)
    expect(run.stdout).not.toBe('')
  })

  test.each(COMMANDS)(
    '%s exits 1 on an unknown flag, and runs nothing',
    async name => {
      const run = await jarvis([name, '--no-such-flag'])
      expect(run.code).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).not.toBe('')
    }
  )
})
