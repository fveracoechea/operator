import {describe, expect, test} from 'bun:test'

describe('the export paths a Consumer Project imports', () => {
  test('./server and ./opencode default-export the same OpenCode Plugin', async () => {
    const server = await import('@fveracoechea/operator/server')
    const opencode = await import('@fveracoechea/operator/opencode')
    expect(Object.keys(server)).toContain('default')
    expect(opencode.default).toBe(server.default)
    expect(server.default).toMatchObject({id: '@fveracoechea/operator'})
    expect(server.default.setup).toBeFunction()
  })

  test('./oxlint exports oxlintConfig', async () => {
    const oxlint = await import('@fveracoechea/operator/oxlint')
    expect(Object.keys(oxlint)).toContain('oxlintConfig')
    expect(oxlint.oxlintConfig).toBeObject()
  })

  test('./oxlint-plugin default-exports the plugin named operator', async () => {
    const plugin = await import('@fveracoechea/operator/oxlint-plugin')
    expect(Object.keys(plugin)).toContain('default')
    expect(plugin.default.meta?.name).toBe('operator')
  })

  test('./oxfmt exports oxfmtConfig and defaultIgnorePatterns', async () => {
    const oxfmt = await import('@fveracoechea/operator/oxfmt')
    expect(Object.keys(oxfmt)).toEqual(
      expect.arrayContaining(['oxfmtConfig', 'defaultIgnorePatterns'])
    )
    expect(oxfmt.oxfmtConfig).toBeObject()
    expect(oxfmt.defaultIgnorePatterns).toEqual(
      expect.arrayContaining(['.agents', '.claude', '.husky'])
    )
  })
})
