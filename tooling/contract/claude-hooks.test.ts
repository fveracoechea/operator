import {describe, expect, test} from 'bun:test'

import {manifest, operator} from './operator.ts'

const HOOKS = [
  'block-prettier',
  'bun-only',
  'bun-run-test',
  'no-co-authored-by',
  'adr-gate',
  'format-on-save',
  'structure',
  'code-style',
]

interface Settings {
  hooks: Record<string, {hooks: {type: string; command: string}[]}[]>
}

/**
 * Each `list` entry: the name line, a summary line, then a settings.json
 * fragment.
 */
function entries(stdout: string) {
  return stdout
    .split('\n\n')
    .filter(block => block.trim().length > 0)
    .map(block => {
      const [name = '', summary = '', ...json] = block.split('\n')
      const settings: Settings = JSON.parse(json.join('\n'))
      return {name, summary, settings}
    })
}

describe('operator claude-hooks', () => {
  test('list prints each Hook in order, with a fragment that runs it through the published package', async () => {
    const {version} = await manifest()
    const run = await operator(['claude-hooks', 'list'])
    expect(run.code).toBe(0)
    const listed = entries(run.stdout)
    expect(listed.map(entry => entry.name)).toEqual(HOOKS)
    for (const {name, summary, settings} of listed) {
      expect(summary).toStartWith('  ')
      const commands = Object.values(settings.hooks).flatMap(groups =>
        groups.flatMap(group => group.hooks)
      )
      expect(commands.length).toBeGreaterThan(0)
      for (const command of commands)
        expect(command).toEqual({
          type: 'command',
          command: `bunx @fveracoechea/operator@${version} claude-hooks ${name}`,
        })
    }
  })

  test.each(HOOKS)(
    '%s takes stdin that is not a hook event, allows it with nothing on stdout, and exits 0',
    async hook => {
      const run = await operator(['claude-hooks', hook], {stdin: 'not json'})
      expect(run.code).toBe(0)
      expect(run.stdout).toBe('')
    }
  )

  test('an unknown Hook is a usage error, and exits 1', async () => {
    const run = await operator(['claude-hooks', 'no-such-hook'], {stdin: '{}'})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })

  test('no Hook name is a usage error, and exits 1', async () => {
    const run = await operator(['claude-hooks'], {stdin: '{}'})
    expect(run.code).toBe(1)
    expect(run.stdout).toBe('')
  })
})
