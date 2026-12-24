import type {Session} from './fixtures/consumer.ts'

import {afterAll, beforeAll, describe, expect, test} from 'bun:test'
import {chmodSync, mkdirSync, symlinkSync} from 'node:fs'
import {join, resolve} from 'node:path'

import {
  committed,
  pack,
  recommendedFormatter,
  session as runSession,
  unpack,
} from './fixtures/consumer.ts'

const repo = resolve(import.meta.dir, '../..')

/**
 * The major this plugin is written against: `opencode --version` prints
 * `opencode v2.x.y`, with a prerelease suffix on a prerelease.
 */
const SUPPORTED_MAJOR = /\bv2\.\d+\.\d+(?:-[\w.]+)?$/

const TIMEOUT = 180_000

async function opencodeVersion() {
  try {
    const proc = Bun.spawn(['opencode', '--version'], {
      stdout: 'pipe',
      stderr: 'ignore',
    })
    const [out, code] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ])
    return code === 0 ? out.trim() : undefined
  } catch {
    return undefined
  }
}

/**
 * The version of the OpenCode on PATH, without which the file skips, since only
 * the real loader proves that OpenCode loads the packed plugin.
 *
 * @see tooling/README.md, section `opencode-plugin/e2e.test.ts`
 */
const installed = await opencodeVersion()

describe.skipIf(!installed)(
  'the packed plugin through the real OpenCode loader',
  () => {
    test('the installed OpenCode is version 2', () => {
      expect(installed).toMatch(SUPPORTED_MAJOR)
    })

    let tarball = ''
    beforeAll(async () => {
      tarball = await pack()
    }, TIMEOUT)
    afterAll(() => unpack(tarball), TIMEOUT)

    async function session(
      mockEnv: Session['mockEnv'],
      check: Session['check'],
      setup: Session['setup'] = {}
    ) {
      await runSession({tarball, mockEnv, check, setup})
    }

    function shell(command: string) {
      return () => ({MOCK_COMMAND: command})
    }

    function write(path: (dir: string) => string) {
      return (dir: string) => ({
        MOCK_TOOL: 'write',
        MOCK_ARGS: JSON.stringify({path: path(dir), content: '# ADR\n'}),
      })
    }

    test(
      'from a plugins entry with no shim, a package manager after cd is denied and the agent reads why',
      async () => {
        await session(
          shell('cd x && npm install'),
          async ({dir, toolResults, evaluated}) => {
            expect(toolResults).toContain('This project is Bun only')
            expect(
              await Bun.file(join(dir, 'package-lock.json')).exists()
            ).toBe(false)
            expect(evaluated).toContainEqual({
              action: 'shell',
              resources: ['npm install'],
            })
          },
          {prepare: async dir => mkdirSync(join(dir, 'x'))}
        )
      },
      TIMEOUT
    )

    test(
      'from the shim, prettier is denied and the agent reads why',
      async () => {
        await session(
          shell('npx prettier --write .'),
          async ({toolResults, evaluated}) => {
            expect(toolResults).toContain('does not use Prettier')
            expect(evaluated).toContainEqual({
              action: 'shell',
              resources: ['npx prettier --write .'],
            })
          },
          {wiring: 'shim'}
        )
      },
      TIMEOUT
    )

    test.each([
      ['block-prettier', true],
      ['bun-only', false],
    ])(
      'with options.disable [%s], prettier --check runs: %p',
      async (disabled, runs) => {
        await session(
          shell('prettier --check .'),
          async ({dir}) => {
            expect(await Bun.file(join(dir, 'prettier-ran')).exists()).toBe(
              runs
            )
          },
          {
            options: {disable: [disabled]},
            prepare: async dir => {
              const bin = join(dir, 'bin', 'prettier')
              await Bun.write(
                bin,
                `#!/bin/sh\ntouch ${join(dir, 'prettier-ran')}\n`
              )
              chmodSync(bin, 0o755)
            },
          }
        )
      },
      TIMEOUT
    )

    test(
      'a patch that updates a file and adds an ADR changes neither',
      async () => {
        const original = 'export const value = 1\n'
        await session(
          () => ({
            MOCK_TOOL: 'patch',
            MOCK_ARGS: JSON.stringify({
              patchText: [
                '*** Begin Patch',
                '*** Update File: src/example.ts',
                '@@',
                '-export const value = 1',
                '+export const value = 2',
                '*** Add File: docs/adr/0099-example.md',
                '+# ADR-0099: Example',
                '*** End Patch',
              ].join('\n'),
            }),
          }),
          async ({dir, toolResults, evaluated}) => {
            expect(toolResults).toContain(
              'written through the `domain-modeling` skill'
            )
            expect(await Bun.file(join(dir, 'src/example.ts')).text()).toBe(
              original
            )
            expect(
              await Bun.file(join(dir, 'docs/adr/0099-example.md')).exists()
            ).toBe(false)
            expect(evaluated).toContainEqual({
              action: 'edit',
              resources: ['src/example.ts', 'docs/adr/0099-example.md'],
            })
          },
          {
            model: 'gpt-mock',
            prepare: async dir => {
              await Bun.write(join(dir, 'src/example.ts'), original)
              mkdirSync(join(dir, 'docs', 'adr'), {recursive: true})
            },
          }
        )
      },
      TIMEOUT
    )

    test.each([
      ['relative', () => 'docs/adr/0099-new.md'],
      [
        'absolute',
        (dir: string) => join(`${dir}-alias`, 'docs/adr/0099-new.md'),
      ],
    ])(
      'an ADR write whose resource is %s is denied',
      async (_name, path) => {
        await session(
          write(path),
          async ({dir, toolResults, evaluated}) => {
            expect(toolResults).toContain(
              'written through the `domain-modeling` skill'
            )
            expect(
              await Bun.file(join(dir, 'docs/adr/0099-new.md')).exists()
            ).toBe(false)
            expect(evaluated).toContainEqual({
              action: 'edit',
              resources: [path(dir)],
            })
          },
          {
            prepare: async dir => {
              mkdirSync(join(dir, 'docs', 'adr'), {recursive: true})
              symlinkSync(dir, `${dir}-alias`)
            },
          }
        )
      },
      TIMEOUT
    )

    test(
      'Code Mode cannot bypass the gates: its shell and write are unknown before OpenCode 2.6, and denied by the Policies from 2.6',
      async () => {
        await session(
          (dir, work) => ({
            MOCK_TOOL: 'execute',
            MOCK_ARGS: JSON.stringify({
              code: [
                `const shell = await tools.shell({command: "npm exec touch ${join(work, 'ran')}", description: "x"}).catch(String)`,
                `const write = await tools.write({path: "${join(dir, 'docs/adr/0099-new.md')}", content: "x"}).catch(String)`,
                'return [shell, write]',
              ].join('\n'),
            }),
          }),
          async ({dir, work, toolResults}) => {
            expect(toolResults).toMatch(
              /Unknown tool 'shell'|This project is Bun only: `npm`/u
            )
            expect(toolResults).toMatch(
              /Unknown tool 'write'|written through the `domain-modeling` skill/u
            )
            expect(await Bun.file(join(work, 'ran')).exists()).toBe(false)
            expect(
              await Bun.file(join(dir, 'docs/adr/0099-new.md')).exists()
            ).toBe(false)
          },
          {
            prepare: async dir => {
              mkdirSync(join(dir, 'docs', 'adr'), {recursive: true})
            },
          }
        )
      },
      TIMEOUT
    )

    test.each([
      [
        'comment-sicko runs as an agent mode with its report tool',
        'comment-sicko',
        'comment_sicko_report',
        {deletions: [], keeps: [], flags: []},
        'Report received. Now write the same report as Markdown',
      ],
      [
        'the build agent starts comment-sicko as a subagent',
        undefined,
        'subagent',
        {agent: 'comment-sicko', description: 'Judge', prompt: 'Judge it.'},
        'The subagent is working in the background',
      ],
    ])(
      '%s',
      async (_name, agent, tool, args, reads) => {
        await session(
          () => ({MOCK_TOOL: tool, MOCK_ARGS: JSON.stringify(args)}),
          async ({toolResults}) => {
            expect(toolResults).toContain(reads)
          },
          agent === undefined ? {} : {agent}
        )
      },
      TIMEOUT
    )

    test(
      'the comment-cleanup tool runs the packed operator workflow command and returns its summary and files',
      async () => {
        await session(
          () => ({
            MOCK_TOOL: 'operator_comment_cleanup',
            MOCK_ARGS: JSON.stringify({
              target: {_tag: 'Paths', paths: ['README.md']},
            }),
          }),
          async ({toolResults}) => {
            expect(toolResults).toContain(
              'comment-cleanup deleted 0 comments (0 -> 0 comment lines in 0 files), skipped 0 and flagged 0 symbols; the patch is in patch.diff.'
            )
            expect(toolResults).toMatch(
              /\/\.operator\/runs\/[^/]+\/patch\.diff/u
            )
          },
          {
            prepare: async dir => committed(dir, {'README.md': '# Consumer\n'}),
          }
        )
      },
      TIMEOUT
    )

    const UNFORMATTED = 'const  a = { b: 1 }\nexport { a }\n'
    const FORMATTED = 'const a = {b: 1}\nexport {a}\n'

    function unformattedWrite(dir: string) {
      return {
        MOCK_TOOL: 'write',
        MOCK_ARGS: JSON.stringify({
          path: join(dir, 'a.ts'),
          content: UNFORMATTED,
        }),
      }
    }

    async function oxfmtPackage() {
      const {version} = await Bun.file(
        join(repo, 'node_modules', 'oxfmt', 'package.json')
      ).json()
      return `oxfmt@${version}`
    }

    async function formattedWith(mode: 'consumer' | 'repo' | 'plain-oxfmt') {
      let written = ''
      await session(
        unformattedWrite,
        async ({dir}) => {
          written = await Bun.file(join(dir, 'a.ts')).text()
        },
        {
          wiring: 'shim',
          packages: [await oxfmtPackage()],
          prepare: async dir => {
            const config = join(dir, 'opencode.json')
            const current = await Bun.file(config).json()
            if (mode === 'repo') {
              const {formatter} = await Bun.file(
                join(repo, 'opencode.json')
              ).json()
              await Bun.write(config, JSON.stringify({...current, formatter}))
              await Bun.write(
                join(dir, 'bunfig.toml'),
                Bun.file(join(repo, 'bunfig.toml'))
              )
              return
            }
            const recommended = await recommendedFormatter()
            const command =
              mode === 'plain-oxfmt'
                ? [
                    join(dir, 'node_modules', '.bin', 'oxfmt'),
                    '--no-error-on-unmatched-pattern',
                    '$FILE',
                  ]
                : recommended.command
            const formatter = {oxfmt: {...recommended, command}}
            await Bun.write(config, JSON.stringify({...current, formatter}))
            await Bun.write(
              join(dir, 'oxfmt.config.ts'),
              "import {defineConfig} from 'oxfmt'\nimport {oxfmtConfig} from '@fveracoechea/operator/oxfmt'\n\nexport default defineConfig({...oxfmtConfig})\n"
            )
          },
        }
      )
      return written
    }

    test(
      'the plugin leaves a written file as the agent wrote it',
      async () => {
        await session(
          unformattedWrite,
          async ({dir}) => {
            expect(await Bun.file(join(dir, 'a.ts')).text()).toBe(UNFORMATTED)
          },
          {packages: [await oxfmtPackage()]}
        )
      },
      TIMEOUT
    )

    test(
      'the recommended formatter entry formats a written file with the shared config under Bun',
      async () => {
        expect(await formattedWith('consumer')).toBe(FORMATTED)
      },
      TIMEOUT
    )

    test(
      "Operator's local entry runs Bun fmt even when standalone Oxfmt is installed",
      async () => {
        expect(await formattedWith('repo')).toBe(FORMATTED)
      },
      TIMEOUT
    )

    test(
      'the entry needs bun --bun: plain oxfmt runs under Node, cannot load the shared config, and leaves the file as written',
      async () => {
        expect(await formattedWith('plain-oxfmt')).toBe(UNFORMATTED)
      },
      TIMEOUT
    )
  }
)
