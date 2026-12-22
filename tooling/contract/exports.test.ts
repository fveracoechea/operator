import {describe, expect, test} from 'bun:test'

describe('the export paths a Consumer Project imports', () => {
  test('./server and ./opencode default-export the same OpenCode Plugin', async () => {
    const server = await import('@terzo-ai/jarvis/server')
    const opencode = await import('@terzo-ai/jarvis/opencode')
    expect(Object.keys(server)).toContain('default')
    expect(opencode.default).toBe(server.default)
    expect(server.default).toMatchObject({id: '@terzo-ai/jarvis'})
    expect(server.default.setup).toBeFunction()
  })

  test('./oxlint exports oxlintConfig', async () => {
    const oxlint = await import('@terzo-ai/jarvis/oxlint')
    expect(Object.keys(oxlint)).toContain('oxlintConfig')
    expect(oxlint.oxlintConfig).toBeObject()
  })

  test('./oxlint-plugin default-exports the plugin named jarvis', async () => {
    const plugin = await import('@terzo-ai/jarvis/oxlint-plugin')
    expect(Object.keys(plugin)).toContain('default')
    expect(plugin.default.meta?.name).toBe('jarvis')
  })

  test('./oxfmt exports oxfmtConfig and defaultIgnorePatterns', async () => {
    const oxfmt = await import('@terzo-ai/jarvis/oxfmt')
    expect(Object.keys(oxfmt)).toEqual(
      expect.arrayContaining(['oxfmtConfig', 'defaultIgnorePatterns'])
    )
    expect(oxfmt.oxfmtConfig).toBeObject()
    expect(oxfmt.defaultIgnorePatterns).toEqual(
      expect.arrayContaining(['.agents', '.claude', '.husky'])
    )
  })
})
