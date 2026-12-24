import {describe, expect, test} from 'bun:test'
import {join, resolve} from 'node:path'

import {recommendedFormatter} from './fixtures/consumer.ts'

const repo = resolve(import.meta.dir, '../..')

describe('docs/opencode-setup.md', () => {
  test('recommends running consumer Oxfmt under Bun', async () => {
    const formatter = await recommendedFormatter()
    expect(formatter.command.slice(0, 3)).toEqual(['bun', '--bun', 'oxfmt'])
    expect(formatter.extensions).toContain('.ts')
  })

  test("Operator's local formatter applies its Bun config", async () => {
    const {formatter} = await Bun.file(join(repo, 'opencode.json')).json()
    const {command, extensions} = formatter.oxfmt
    expect(extensions).toContain('.ts')
    expect(command.at(-1)).toBe('$FILE')
    const result = Bun.spawnSync(
      [...command.slice(0, -1), '--stdin-filepath=src/editor-probe.ts'],
      {cwd: repo, stdin: new TextEncoder().encode('const x = { y: 1 };\n')}
    )
    expect(result.exitCode).toBe(0)
    expect(result.stdout.toString()).toBe('const x = {y: 1}\n')
  })
})
