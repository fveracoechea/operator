import type {
  HookDecision,
  HookEvent,
  HookEventName,
} from './fixtures/operator.ts'

import {describe, expect, test} from 'bun:test'
import {mkdtempSync, symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {operator, project, repo, runHook} from './fixtures/operator.ts'

const EDIT_TOOLS = 'Write|Edit|MultiEdit|NotebookEdit'

interface Wiring {
  event: HookEventName
  matcher?: string
}

/** The eight Hooks in `claude-hooks list` order, with their frozen wiring. */
const HOOKS: {name: string; wiring: Wiring[]}[] = [
  {name: 'block-prettier', wiring: [{event: 'PreToolUse', matcher: 'Bash'}]},
  {name: 'bun-only', wiring: [{event: 'PreToolUse', matcher: 'Bash'}]},
  {name: 'bun-run-test', wiring: [{event: 'PreToolUse', matcher: 'Bash'}]},
  {
    name: 'no-co-authored-by',
    wiring: [{event: 'PreToolUse', matcher: 'Bash'}],
  },
  {
    name: 'adr-gate',
    wiring: [
      {event: 'PreToolUse', matcher: EDIT_TOOLS},
      {event: 'PostToolUse', matcher: 'Skill'},
      {event: 'SessionEnd'},
    ],
  },
  {
    name: 'format-on-save',
    wiring: [{event: 'PostToolUse', matcher: EDIT_TOOLS}],
  },
  {name: 'structure', wiring: [{event: 'PostToolUse', matcher: EDIT_TOOLS}]},
  {name: 'code-style', wiring: [{event: 'PostToolUse', matcher: EDIT_TOOLS}]},
]

function bash(command: string, session = crypto.randomUUID()): HookEvent {
  return {
    hook_event_name: 'PreToolUse',
    session_id: session,
    tool_name: 'Bash',
    tool_input: {command},
  }
}

function edit(
  event: 'PreToolUse' | 'PostToolUse',
  path: string,
  session = crypto.randomUUID()
): HookEvent {
  return {
    hook_event_name: event,
    session_id: session,
    tool_name: 'Write',
    tool_input: {file_path: path},
  }
}

interface HookCase {
  hook: string
  input: string
  files?: Record<string, string>
  event: (dir: string) => HookEvent
  decision: HookDecision
}

const TEST_SCRIPT = JSON.stringify({scripts: {test: 'bun test ./src'}})

/** An allow input and a deny or context input for each Hook. */
const CASES: HookCase[] = [
  {
    hook: 'block-prettier',
    input: 'a Prettier command',
    event: () => bash('npx prettier --write .'),
    decision: 'deny',
  },
  {
    hook: 'block-prettier',
    input: 'a commit message that names Prettier',
    event: () => bash('git commit -m "drop prettier"'),
    decision: 'allow',
  },
  {
    hook: 'bun-only',
    input: 'npm',
    event: () => bash('npm install'),
    decision: 'deny',
  },
  {
    hook: 'bun-only',
    input: 'bunx',
    event: () => bash('bunx oxfmt --check .'),
    decision: 'allow',
  },
  {
    hook: 'bun-run-test',
    input: 'a bare bun test beside a test script',
    files: {'package.json': TEST_SCRIPT},
    event: () => bash('bun test'),
    decision: 'deny',
  },
  {
    hook: 'bun-run-test',
    input: 'bun run test beside a test script',
    files: {'package.json': TEST_SCRIPT},
    event: () => bash('bun run test'),
    decision: 'allow',
  },
  {
    hook: 'bun-run-test',
    input: 'a bare bun test with no test script',
    files: {'package.json': '{}'},
    event: () => bash('bun test'),
    decision: 'allow',
  },
  {
    hook: 'no-co-authored-by',
    input: 'a commit whose message file carries a Co-authored-by trailer',
    files: {'message.txt': 'fix: x\n\nCo-authored-by: A <a@b.c>\n'},
    event: () => bash('git commit -F message.txt'),
    decision: 'deny',
  },
  {
    hook: 'no-co-authored-by',
    input: 'a commit with no trailer',
    event: () => bash('git commit -m "fix: x"'),
    decision: 'allow',
  },
  {
    hook: 'adr-gate',
    input: 'an edit under docs/adr',
    files: {'docs/adr/0001-old.md': '# ADR\n'},
    event: dir => edit('PreToolUse', join(dir, 'docs/adr/0099-new.md')),
    decision: 'deny',
  },
  {
    hook: 'adr-gate',
    input: 'an edit elsewhere',
    files: {'docs/adr/0001-old.md': '# ADR\n'},
    event: dir => edit('PreToolUse', join(dir, 'src/a.ts')),
    decision: 'allow',
  },
  {
    hook: 'format-on-save',
    input: 'a file oxfmt cannot parse',
    files: {'broken.ts': 'const = \n'},
    event: dir => edit('PostToolUse', join(dir, 'broken.ts')),
    decision: 'context',
  },
  {
    hook: 'format-on-save',
    input: 'a file oxfmt can format',
    files: {'a.ts': 'export const  a = 1\n'},
    event: dir => edit('PostToolUse', join(dir, 'a.ts')),
    decision: 'allow',
  },
  {
    hook: 'structure',
    input: 'a test with no unit beside it',
    files: {'src/parts/lonely.test.ts': 'export {}\n'},
    event: dir => edit('PostToolUse', join(dir, 'src/parts/lonely.test.ts')),
    decision: 'context',
  },
  {
    hook: 'structure',
    input: 'a unit',
    files: {'src/parts/a.ts': 'export {}\n'},
    event: dir => edit('PostToolUse', join(dir, 'src/parts/a.ts')),
    decision: 'allow',
  },
  {
    hook: 'code-style',
    input: 'a router that loads a missing skill',
    files: {'CODE_STYLE.md': 'Load `/nope`.\n'},
    event: dir => edit('PostToolUse', join(dir, 'CODE_STYLE.md')),
    decision: 'context',
  },
  {
    hook: 'code-style',
    input: 'a clean router',
    files: {'CODE_STYLE.md': '# Code style\n'},
    event: dir => edit('PostToolUse', join(dir, 'CODE_STYLE.md')),
    decision: 'allow',
  },
]

/** A project for `files`, with this repo's oxfmt for `format-on-save`. */
async function hookProject(files: Record<string, string> = {}) {
  const dir = await project(files)
  symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'))
  return dir
}

function stateHome() {
  return {
    XDG_STATE_HOME: mkdtempSync(join(tmpdir(), 'operator-contract-state-')),
  }
}

describe('claude-hooks list', () => {
  async function listed() {
    const {stdout, stderr, code} = await operator({
      args: ['claude-hooks', 'list'],
    })
    expect({stderr, code}).toEqual({stderr: '', code: 0})
    expect(stdout.endsWith('\n\n')).toBe(true)
    return stdout
      .trimEnd()
      .split('\n\n')
      .map(block => {
        const [name = '', summary = '', ...json] = block.split('\n')
        return {name, summary, settings: JSON.parse(json.join('\n'))}
      })
  }

  test('names the eight Hooks in order, each with a summary', async () => {
    const blocks = await listed()
    expect(blocks.map(block => block.name)).toEqual(HOOKS.map(h => h.name))
    for (const {summary} of blocks) expect(summary).toMatch(/^ {2}\S/)
  })

  test('each fragment is valid settings that runs its Hook through the operator on PATH', async () => {
    const launcher = 'operator'
    for (const [index, {name, settings}] of (await listed()).entries()) {
      const expected = HOOKS[index]
      const hooks: Record<string, unknown[]> = {}
      for (const {event, matcher} of expected?.wiring ?? []) {
        const entry = {
          type: 'command',
          command: `${launcher} claude-hooks ${name}`,
        }
        hooks[event] ??= []
        hooks[event].push(
          matcher === undefined ? {hooks: [entry]} : {matcher, hooks: [entry]}
        )
      }
      expect(settings).toEqual({hooks})
    }
  })

  test("each fragment's command, with the local bin as launcher, runs its Hook", async () => {
    const dir = await hookProject()
    for (const {name, settings} of await listed()) {
      const [command = ''] = Object.values(settings.hooks).flatMap(entries =>
        (entries as {hooks: {command: string}[]}[]).flatMap(entry =>
          entry.hooks.map(hook => hook.command)
        )
      )
      const args = command.split(' ').slice(1)
      // oxlint-disable-next-line no-await-in-loop -- one Hook at a time keeps a failure readable
      const ran = await operator({
        args,
        stdin: JSON.stringify({
          hook_event_name: 'SessionEnd',
          session_id: name,
        }),
        cwd: dir,
        env: {CLAUDE_PROJECT_DIR: dir, ...stateHome()},
      })
      expect({name, code: ran.code, stdout: ran.stdout}).toEqual({
        name,
        code: 0,
        stdout: '',
      })
    }
  })
})

describe('each Hook, through the bin', () => {
  test.each(CASES)(
    '$hook: $input gives $decision, exit 0',
    async ({hook, files, event, decision}) => {
      const dir = await hookProject(files)
      const ran = await runHook({
        hook,
        event: event(dir),
        dir,
        env: stateHome(),
      })
      expect({code: ran.code, decision: ran.decision}).toEqual({
        code: 0,
        decision,
      })
    }
  )

  test('every Hook has an allow case and a deny or context case', () => {
    for (const {name} of HOOKS) {
      const decisions = new Set(
        CASES.filter(({hook}) => hook === name).map(c => c.decision)
      )
      expect(decisions.has('allow')).toBe(true)
      expect(decisions.has('deny') || decisions.has('context')).toBe(true)
    }
  })

  test.each(HOOKS.map(({name}) => name))(
    '%s allows stdin that is not a hook event, exit 0',
    async hook => {
      const dir = await hookProject()
      const ran = await operator({
        args: ['claude-hooks', hook],
        stdin: 'not json',
        cwd: dir,
        env: {CLAUDE_PROJECT_DIR: dir},
      })
      expect({code: ran.code, stdout: ran.stdout}).toEqual({
        code: 0,
        stdout: '',
      })
    }
  )

  test('format-on-save with no oxfmt in the project allows, exit 0', async () => {
    const dir = await project({'a.ts': 'export const a = 1\n'})
    const ran = await runHook({
      hook: 'format-on-save',
      event: edit('PostToolUse', join(dir, 'a.ts')),
      dir,
    })
    expect({code: ran.code, decision: ran.decision}).toEqual({
      code: 0,
      decision: 'allow',
    })
  })
})

describe('adr-gate across a session', () => {
  test('MultiEdit protects a link to docs/adr while a sibling directory stays editable', async () => {
    const dir = await hookProject({'docs/adr/0001-old.md': '# ADR\n'})
    symlinkSync(join(dir, 'docs/adr'), join(dir, 'decisions'))
    const env = stateHome()
    const paths = ['decisions/0001-old.md', 'docs/adr-drafts/0001-draft.md']
    const decisions = await Promise.all(
      paths.map(async path => {
        const ran = await runHook({
          hook: 'adr-gate',
          event: {
            ...edit('PreToolUse', join(dir, path)),
            tool_name: 'MultiEdit',
          },
          dir,
          env,
        })
        expect(ran.code).toBe(0)
        return ran.decision
      })
    )
    expect(decisions).toEqual(['deny', 'allow'])
  })

  test('only a successful domain-modeling call grants its session until SessionEnd', async () => {
    const dir = await hookProject({'docs/adr/0001-old.md': '# ADR\n'})
    const env = stateHome()
    const session = crypto.randomUUID()
    const persisted = join(env.XDG_STATE_HOME, 'operator', 'adr-gate', session)
    const adrEdit = edit('PreToolUse', join(dir, 'docs/adr/0099.md'), session)
    async function decide(event: HookEvent) {
      const ran = await runHook({hook: 'adr-gate', event, dir, env})
      expect({code: ran.code, stderr: ran.stderr}).toEqual({
        code: 0,
        stderr: '',
      })
      return ran.decision
    }

    const skill: HookEvent = {
      hook_event_name: 'PreToolUse',
      session_id: session,
      tool_name: 'Skill',
      tool_input: {skill: 'domain-modeling'},
    }
    expect(await decide(adrEdit)).toBe('deny')
    expect(await decide(skill)).toBe('allow')
    expect(await decide(adrEdit)).toBe('deny')
    expect(
      await decide({...skill, hook_event_name: 'PostToolUseFailure'})
    ).toBe('allow')
    expect(await decide(adrEdit)).toBe('deny')
    expect(
      await decide({
        ...skill,
        hook_event_name: 'PostToolUse',
        tool_input: {skill: 'tdd'},
      })
    ).toBe('allow')
    expect(await decide(adrEdit)).toBe('deny')
    expect(
      await decide({
        ...skill,
        hook_event_name: 'PostToolUse',
        tool_input: {skill: 'adr'},
      })
    ).toBe('allow')
    expect(await decide(adrEdit)).toBe('deny')
    expect(await decide({...skill, hook_event_name: 'PostToolUse'})).toBe(
      'allow'
    )
    expect(await decide(adrEdit)).toBe('allow')
    expect(
      await decide(edit('PreToolUse', join(dir, 'docs/adr/0099.md')))
    ).toBe('deny')
    expect(
      await decide({hook_event_name: 'SessionEnd', session_id: session})
    ).toBe('allow')
    expect(await Bun.file(persisted).exists()).toBe(false)
    expect(await decide(adrEdit)).toBe('deny')
  })
})
