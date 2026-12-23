import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {Files} from '../../lib/files.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {AgentHost} from '../agent-host/main.ts'
import {DomainSpecificAgents} from '../domain-specific-agents/main.ts'
import {Git} from '../git/main.ts'
import {CommentSicko, Judged, Scope} from './main.ts'

/**
 * A committed repo whose working tree then gains comments that only a snapshot
 * sees.
 */
const repo = Effect.fn('CommentSickoTest.repo')(function* () {
  const cwd = yield* Files.tempFolder
  const result = yield* Subprocess.run({
    cmd: [
      'bash',
      '-ec',
      [
        'git init -q -b main',
        'git config user.email test@example.com',
        'git config user.name Test',
        'mkdir -p src',
        "printf 'const a = 1\\n' > src/a.ts",
        'git add -A',
        'git commit -q -m init',
        "printf '// one\\nconst a = 1 // trailing\\n/**\\n * two\\n */\\n' > src/a.ts",
        "printf 'const b = 2\\n' > src/b.ts",
        "printf '// generated\\n' > src/c.gen.ts",
        "printf '// not code\\n' > src/notes.md",
        "printf '.c { /* style */ }\\n/* sheet */\\n' > src/d.css",
      ].join('\n'),
    ],
    cwd,
  })
  if (result.exitCode !== 0) return yield* Effect.die(result.stderr)
  return cwd
})

const layer = CommentSicko.layerNoDeps.pipe(
  Layer.provideMerge(Git.layer),
  Layer.provide(Layer.mock(AgentHost, {}))
)

describe('CommentSicko.count', () => {
  test('counts whole comment lines per source file at the snapshot, skipping generated files', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const sicko = yield* CommentSicko
        const snapshot = yield* git.snapshot({cwd})
        const counted = yield* sicko.count({
          cwd,
          commit: snapshot.commit,
          paths: ['src'],
        })
        expect(counted).toEqual({
          files: [
            {path: 'src/a.ts', comments: 4},
            {path: 'src/d.css', comments: 1},
          ],
          total: 5,
          directives: [],
        })
      }),
    }))

  test('counts only the paths it is given', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const sicko = yield* CommentSicko
        const snapshot = yield* git.snapshot({cwd})
        const counted = yield* sicko.count({
          cwd,
          commit: snapshot.commit,
          paths: ['src/b.ts', 'src/c.gen.ts'],
        })
        expect(counted).toEqual({files: [], total: 0, directives: []})
      }),
    }))

  test('counts each directive in the source files, so Verify sees one go', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        yield* GitTest.shell({
          cwd,
          script: [
            "printf '// @public\\n/*! MIT */\\n// oxlint-disable-next-line no-console -- cli\\n// oxlint-disable-next-line no-alert -- cli\\n' > src/e.ts",
            "printf '// @public\\n' > src/e.gen.ts",
          ].join('\n'),
        })
        const git = yield* Git
        const sicko = yield* CommentSicko
        const snapshot = yield* git.snapshot({cwd})
        const counted = yield* sicko.count({
          cwd,
          commit: snapshot.commit,
          paths: ['src/e.ts', 'src/e.gen.ts'],
        })
        expect(counted.directives).toEqual([
          {directive: 'oxlint-disable', count: 2},
          {directive: '/*!', count: 1},
          {directive: '@public', count: 1},
        ])
      }),
    }))

  test('counts nothing for no paths, rather than the whole commit', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const git = yield* Git
        const sicko = yield* CommentSicko
        const snapshot = yield* git.snapshot({cwd})
        const counted = yield* sicko.count({
          cwd,
          commit: snapshot.commit,
          paths: [],
        })
        expect(counted).toEqual({files: [], total: 0, directives: []})
      }),
    }))
})

const JUDGED: Judged = {
  deletions: [{path: 'src/a.ts', text: '// one'}],
  keeps: [
    {
      path: 'src/a.ts',
      text: '/** Safari drops the event. */',
      clause: 'foreign-constraint',
    },
  ],
  flags: [
    {
      path: 'src/a.ts',
      symbol: 'a',
      comment: '// trailing',
      kind: 'rename',
      reason: 'The name should say what the comment did.',
    },
  ],
}

interface Call {
  readonly agent: string
  readonly cwd: string | undefined
  readonly prompt: string
}

describe('CommentSicko.judge', () => {
  test('runs comment-sicko on the paths and returns its decoded report', async () => {
    const calls: Call[] = []
    const answer: unknown = JUDGED
    const host = Layer.mock(AgentHost, {
      run: input => {
        calls.push({agent: input.agent, cwd: input.cwd, prompt: input.prompt})
        return Schema.decodeUnknownEffect(input.report)(answer).pipe(
          Effect.orDie
        )
      },
    })
    await EffectTest.run({
      layer: CommentSicko.layerNoDeps.pipe(Layer.provide([Git.layer, host])),
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        const judged = yield* sicko.judge({
          cwd: '/repo',
          scope: Scope.cases.Sweep.make({paths: ['src/a.ts']}),
        })
        expect(judged).toEqual(JUDGED)
        expect(calls.map(({agent, cwd}) => ({agent, cwd}))).toEqual([
          {agent: 'comment-sicko', cwd: '/repo'},
        ])
        expect(calls[0]?.prompt).toContain('- src/a.ts')
      }),
    })
  })

  test('names the added lines of a diff, so only their comments are judged', async () => {
    const prompts: string[] = []
    const answer: unknown = JUDGED
    const host = Layer.mock(AgentHost, {
      run: input => {
        prompts.push(input.prompt)
        return Schema.decodeUnknownEffect(input.report)(answer).pipe(
          Effect.orDie
        )
      },
    })
    await EffectTest.run({
      layer: CommentSicko.layerNoDeps.pipe(Layer.provide([Git.layer, host])),
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        yield* sicko.judge({
          cwd: '/repo',
          scope: Scope.cases.Diff.make({
            files: [
              {
                path: 'src/a.ts',
                ranges: [
                  {start: 3, end: 5},
                  {start: 9, end: 9},
                ],
              },
            ],
          }),
        })
        expect(prompts[0]).toContain('- src/a.ts: lines 3-5, 9')
      }),
    })
  })

  test('fails with StepIncomplete when comment-sicko gives no report', async () =>
    EffectTest.run({
      layer: CommentSicko.layerNoDeps.pipe(
        Layer.provide([
          Git.layer,
          AgentHost.layerTest({
            'comment-sicko': {incomplete: 'steps-exhausted'},
          }),
        ])
      ),
      effect: Effect.gen(function* () {
        const sicko = yield* CommentSicko
        const error = yield* sicko
          .judge({
            cwd: '/repo',
            scope: Scope.cases.Sweep.make({paths: ['src/a.ts']}),
          })
          .pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'AgentHost.StepIncomplete',
          agent: 'comment-sicko',
          reason: 'steps-exhausted',
        })
      }),
    }))
})

describe('the comment-sicko agent file', () => {
  test('ports pstack voice as a mode all agent on Opus 5.5 medium that loads no-comments', async () =>
    EffectTest.run({
      layer: DomainSpecificAgents.layer({agents: [CommentSicko.agent]}),
      effect: Effect.gen(function* () {
        const agents = yield* DomainSpecificAgents
        const joined = yield* agents.join({agent: 'comment-sicko'})
        expect(joined.agent).toMatchObject({
          mode: 'all',
          model: {
            providerID: 'anthropic',
            id: 'claude-opus-5-5',
            variant: 'medium',
          },
          skills: ['no-comments'],
          report: {name: 'comment_sicko_report', schema: Judged},
        })
        expect(joined.agent.prompt).toContain('Yes... Ha ha ha... Yes!')
        expect(joined.agent.prompt).toContain(
          'Every `MUST KILL` is a Reshape Flag in my report'
        )
      }),
    }))
})
