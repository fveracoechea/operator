import {describe, expect, test} from 'bun:test'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {binPath, operator, packageJson, repo} from './fixtures/operator.ts'

interface SettingsEntry {
  matcher?: string
  hooks: {type: string; command: string}[]
}

const settings: {hooks: Record<string, SettingsEntry[]>} = await Bun.file(
  join(repo, '.claude/settings.json')
).json()

/** One wired Hook: the event, the matcher and the command line. */
function wired(hooks: Record<string, SettingsEntry[]>) {
  return Object.entries(hooks).flatMap(([event, entries]) =>
    entries.flatMap(({matcher, hooks: commands}) =>
      commands.map(({type, command}) => ({event, matcher, type, command}))
    )
  )
}

const HOOK_NAME = / claude-hooks (?<name>[\w-]+)$/

function hookName(command: string) {
  return HOOK_NAME.exec(command)?.groups?.name ?? ''
}

/** A Claude Code event for `event` and `matcher` that every Hook allows. */
function allowEvent(event: string, matcher: string | undefined, dir: string) {
  const session = {hook_event_name: event, session_id: crypto.randomUUID()}
  if (matcher === undefined) return session
  if (matcher === 'Skill')
    return {
      ...session,
      tool_name: 'Skill',
      tool_input: {skill: 'domain-modeling'},
    }
  const tool = matcher.split('|').includes('Bash') ? 'Bash' : 'Write'
  const input =
    tool === 'Bash' ? {command: 'git status'} : {file_path: join(dir, 'a.ts')}
  return {...session, tool_name: tool, tool_input: input}
}

describe('.claude/settings.json', () => {
  const rows = wired(settings.hooks)

  test('every command runs the bin.operator path from the project, by Hook name', () => {
    for (const {type, command} of rows) {
      expect(type).toBe('command')
      expect(command).toBe(
        `bun "$CLAUDE_PROJECT_DIR"/${binPath} claude-hooks ${hookName(command)}`
      )
    }
  })

  test('wires exactly the Hooks that claude-hooks list wires, on the same events and matchers', async () => {
    const {stdout} = await operator({args: ['claude-hooks', 'list']})
    const listed = stdout
      .trimEnd()
      .split('\n\n')
      .flatMap(block =>
        wired(JSON.parse(block.split('\n').slice(2).join('\n')).hooks)
      )
    function key(input: (typeof rows)[number]) {
      const {event, matcher, command} = input
      return `${event} ${matcher ?? ''} ${hookName(command)}`
    }
    expect(listed.length).toBe(rows.length)
    expect(rows.map(key).sort()).toEqual(listed.map(key).sort())
  })

  test.each(
    rows.map(row => [`${hookName(row.command)} on ${row.event}`, row] as const)
  )(
    '%s: the command allows an allow input with exit 0 and no output',
    async (_name, {event, matcher, command}) => {
      const dir = mkdtempSync(join(tmpdir(), 'operator-contract-wiring-'))
      await Bun.write(join(dir, 'a.ts'), 'export const a = 1\n')
      const proc = Bun.spawn(['sh', '-c', command], {
        cwd: dir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: repo,
          XDG_STATE_HOME: mkdtempSync(
            join(tmpdir(), 'operator-contract-state-')
          ),
        },
        stdin: new Blob([JSON.stringify(allowEvent(event, matcher, dir))]),
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      expect({code, stdout, stderr}).toEqual({code: 0, stdout: '', stderr: ''})
    }
  )
})

describe('the .opencode plugin shim', () => {
  test('its default export is the one exports["./server"] names', async () => {
    const shim = await import(join(repo, '.opencode/plugins/operator.ts'))
    const server = await import(
      join(repo, packageJson.exports['./server']?.default ?? '')
    )
    expect(shim.default).toBeDefined()
    expect(shim.default).toBe(server.default)
    expect(Object.keys(shim)).toEqual(['default'])
  })
})
