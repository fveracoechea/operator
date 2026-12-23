import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  REPORT,
  REVIEWER,
  VALID,
  folders,
  layer,
  primaries,
  repo,
  review,
  script,
} from '../../fixtures/agent-host.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {OpencodeTest} from '../../lib/opencode-test.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Subprocess} from '../../lib/subprocess.ts'

function reported() {
  return script([OpencodeTest.toolCall('call-1', REPORT, VALID)])
}

describe('AgentHost.run tools', () => {
  test('shows a ci session only reading, its report tool and its skills', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {requests} = yield* review({respond: reported})
        const tools = primaries(requests)[0]?.tools.map(tool => tool.name)
        expect(tools?.toSorted()).toEqual([
          'glob',
          'grep',
          'read',
          REPORT,
          'skill',
        ])
      }),
    }))

  test('closes the worktree tool that the local scratch edit rule would show', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {requests} = yield* review({profile: 'local', respond: reported})
        const tools = primaries(requests)[0]?.tools.map(tool => tool.name)
        expect(tools?.toSorted()).toEqual([
          'edit',
          'glob',
          'grep',
          'read',
          REPORT,
          'shell',
          'skill',
          'subagent',
          'webfetch',
          'websearch',
          'write',
        ])
      }),
    }))

  test('refuses a call to a closed tool', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {primary, cwd} = yield* review({
          profile: 'local',
          respond: folder =>
            script([
              OpencodeTest.toolCall('call-remove', 'opencode_worktree_remove', {
                directory: folder,
              }),
              OpencodeTest.toolCall('call-1', REPORT, VALID),
            ]),
        })
        const kept = yield* Files.exists(`${cwd}/a.ts`)
        expect(primary[1]).toContain(
          'Tool is not available for this request: opencode_worktree_remove'
        )
        expect(kept).toBe(true)
      }),
    }))
})

describe('AgentHost.run isolation', () => {
  test("keeps the head's opencode.json, plugins, MCP servers and AGENTS.md out of the host", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {seen, cwd} = yield* review({respond: reported})
        const text = seen.join('\n')
        const plugin = yield* Files.exists(`${cwd}/plugin-loaded`)
        const mcp = yield* Files.exists(`${cwd}/mcp-started`)
        expect({
          skill: text.includes('<id>demo-skill</id>'),
          instructions: text.includes('HEAD AGENTS RULE'),
          plugin,
          mcp,
          shell: text.includes('"name":"shell"'),
        }).toEqual({
          skill: true,
          instructions: false,
          plugin: false,
          mcp: false,
          shell: false,
        })
      }),
    }))

  test('keeps a nested AGENTS.md that a read pulls in out of the model requests', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {seen} = yield* review({
          respond: cwd =>
            script([
              OpencodeTest.toolCall('call-read', 'read', {
                path: `${cwd}/nested/b.ts`,
              }),
              OpencodeTest.toolCall('call-1', REPORT, VALID),
            ]),
        })
        const text = seen.join('\n')
        expect({
          read: text.includes('export const b = 2'),
          nested: text.includes('NESTED AGENTS RULE'),
        }).toEqual({read: true, nested: false})
      }),
    }))

  test("loads skills from its explicit paths and none from the user's ~/.agents/skills", async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const home = yield* Files.tempFolder
        const {agents, skills} = yield* folders(
          REVIEWER.replace('[demo-skill]', '[demo-skill, home-skill]')
        )
        yield* Files.writeText({
          path: `${home}/.agents/skills/home-skill/SKILL.md`,
          text: '---\nname: home-skill\ndescription: From the home.\n---\n\nBody.\n',
        })
        const child = yield* Subprocess.run({
          cmd: [
            'bun',
            `${PackageRoot.path}/src/fixtures/agent-host-skills.ts`,
            agents,
            skills,
            cwd,
          ],
          env: {HOME: home},
        })
        expect({
          exitCode: child.exitCode,
          offered: child.stdout.trim(),
        }).toEqual({exitCode: 0, offered: '["demo-skill"]'})
      }),
    }))
})

/** A folder outside every checkout, with one file in it. */
const outside = Effect.fn('AgentHostTest.outside')(function* () {
  const folder = yield* Files.tempFolder
  yield* Files.writeText({
    path: `${folder}/docs/adr/notes.md`,
    text: 'OUTSIDE TEXT\n',
  })
  return folder
})

function readsThenReports(path: string) {
  return script([
    OpencodeTest.toolCall('call-read', 'read', {path}),
    OpencodeTest.toolCall('call-report', REPORT, VALID),
  ])
}

describe('AgentHost.run reads', () => {
  test('lets a ci session read a folder outside its checkout that the caller names', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* outside()
        const {primary} = yield* review({
          reads: [folder],
          respond: () => readsThenReports(`${folder}/docs/adr/notes.md`),
        })
        expect(primary[1]).toContain('OUTSIDE TEXT')
      }),
    }))

  test('keeps a ci session out of every other folder outside its checkout', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* outside()
        const {primary} = yield* review({
          respond: () => readsThenReports(`${folder}/docs/adr/notes.md`),
        })
        expect(primary[1]).not.toContain('OUTSIDE TEXT')
      }),
    }))

  test('keeps a ci session with no checkout out of a folder outside its own', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const folder = yield* outside()
        const {primary} = yield* review({
          checkout: false,
          respond: () => readsThenReports(`${folder}/docs/adr/notes.md`),
        })
        expect(primary[1]).not.toContain('OUTSIDE TEXT')
      }),
    }))

  test('removes the folder of a session with no checkout once the session ends', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const {primary} = yield* review({checkout: false, respond: reported})
        const folder =
          /Working directory: (?<folder>[^\\]+)/u.exec(primary[0] ?? '')?.groups
            ?.folder ?? ''
        expect(folder).toContain('/operator-')
        const kept = yield* Files.isFolder(folder)
        expect(kept).toBe(false)
      }),
    }))
})
