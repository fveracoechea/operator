import {afterAll, describe, expect, test} from 'bun:test'
import {mkdtempSync, realpathSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {REPO, operator, spawn} from './operator.ts'

const FOLDER = realpathSync(join(REPO, 'src/modules/herdr-plugin'))

describe('operator herdr event', () => {
  test('exits 0 on a malformed event, and says on stderr why it did nothing', async () => {
    const run = await operator(['herdr', 'event'], {
      env: {
        ...process.env,
        HERDR_PLUGIN_EVENT: 'worktree.created',
        HERDR_PLUGIN_EVENT_JSON: 'not json',
      },
    })
    expect(run).toEqual({
      code: 0,
      stdout: '',
      stderr:
        'operator herdr event: HERDR_PLUGIN_EVENT_JSON is not a worktree.created event, so nothing was prepared: Expected a valid JSON string\n',
    })
  })
})

/**
 * A Herdr whose plugin registry is a temporary folder, never the person's: a
 * short root keeps its socket path under the macOS limit of 104 bytes.
 */
const root = realpathSync(mkdtempSync(join(tmpdir(), 'oph-')))
const env = {
  ...process.env,
  XDG_CONFIG_HOME: join(root, 'config'),
  HOME: root,
  HERDR_ENV: undefined,
  HERDR_SOCKET_PATH: undefined,
  HERDR_WORKSPACE_ID: undefined,
  HERDR_TAB_ID: undefined,
  HERDR_PANE_ID: undefined,
}

afterAll(() => rmSync(root, {recursive: true, force: true}))

interface Plugin {
  plugin_id: string
  plugin_root: string
  events?: {on: string; command: string[]}[]
}

async function plugins() {
  const run = await spawn(['herdr', 'plugin', 'list', '--json'], {env})
  const parsed = JSON.parse(run.stdout) as {result: {plugins: Plugin[]}}
  return parsed.result.plugins
}

describe.skipIf(Bun.which('herdr') === null)('operator herdr link', () => {
  test('links the shipped manifest, whose one hook runs operator herdr event on worktree.created', async () => {
    const run = await operator(['herdr', 'link'], {env})
    expect(run).toEqual({
      code: 0,
      stdout: `Linked Herdr plugin operator from ${FOLDER}\n`,
      stderr: '',
    })
    expect(await plugins()).toEqual([
      expect.objectContaining({
        plugin_id: 'operator',
        plugin_root: FOLDER,
        events: [
          {on: 'worktree.created', command: ['operator', 'herdr', 'event']},
        ],
      }),
    ])
    expect((await operator(['herdr', 'link'], {env})).code).toBe(0)
  })

  test('leaves a plugin of the same id from another folder, unless --replace', async () => {
    const other = join(root, 'other')
    await Bun.write(
      join(other, 'herdr-plugin.toml'),
      [
        'id = "operator"',
        'name = "Other"',
        'version = "1.0.0"',
        'min_herdr_version = "0.9.1"',
        'platforms = ["linux", "macos"]',
        '',
      ].join('\n')
    )
    expect((await spawn(['herdr', 'plugin', 'link', other], {env})).code).toBe(
      0
    )

    const refused = await operator(['herdr', 'link'], {env})
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain(
      `Herdr already links plugin operator from ${other}, so it was left in place. Rerun with --replace`
    )
    expect((await plugins()).map(plugin => plugin.plugin_root)).toEqual([other])

    const replaced = await operator(['herdr', 'link', '--replace'], {env})
    expect(replaced).toEqual({
      code: 0,
      stdout: `Linked Herdr plugin operator from ${FOLDER}, in place of the one from ${other}\n`,
      stderr: '',
    })
    expect((await plugins()).map(plugin => plugin.plugin_root)).toEqual([
      FOLDER,
    ])
  })
})
