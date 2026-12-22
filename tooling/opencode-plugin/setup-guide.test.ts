import {describe, expect, test} from 'bun:test'
import {join, resolve} from 'node:path'

const repo = resolve(import.meta.dir, '../..')

const JSON_BLOCK = /```json\n(?<body>[\s\S]*?)```/g

async function guideConfigs() {
  const guide = await Bun.file(join(repo, 'docs/opencode-setup.md')).text()
  return [...guide.matchAll(JSON_BLOCK)].map(
    match => JSON.parse(match.groups?.body ?? '') as Record<string, unknown>
  )
}

describe('docs/opencode-setup.md', () => {
  test("its formatter entry is the one operator's opencode.json runs and the e2e test proves", async () => {
    const {formatter} = await Bun.file(join(repo, 'opencode.json')).json()
    const withFormatter = (await guideConfigs()).filter(
      config => 'formatter' in config
    )
    expect(withFormatter.map(config => config['formatter'])).toEqual([
      formatter,
    ])
  })
})
