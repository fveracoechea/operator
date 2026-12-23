import type {Judged} from '../modules/comment-sicko/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {layerAnswering, layerWith, repo} from '../fixtures/comment-cleanup.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CommentCleanup} from './comment-cleanup.ts'

const JUDGED: Judged = {
  deletions: [{path: 'a.ts', text: '// one'}],
  keeps: [],
  flags: [],
}

const layer = layerWith(JUDGED)

const input = {
  target: {_tag: 'Paths', paths: ['a.ts', 'b.ts']},
  deliver: 'return',
} as const

describe('CommentCleanup', () => {
  test('counts the comment lines of the sweep before and after Comment Sicko judged and Apply deleted', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        expect(run.result.before).toEqual({
          files: [{path: 'a.ts', comments: 2}],
          total: 2,
          directives: [],
        })
        expect(run.result.judged).toEqual(JUDGED)
        expect(run.result.applied.deletions).toEqual(JUDGED.deletions)
        expect(run.result.verified).toEqual({
          after: {
            files: [{path: 'a.ts', comments: 1}],
            total: 1,
            directives: [],
          },
          checked: ['a.ts'],
          byHand: [],
        })
      }),
    }))

  test('a sweep leaves out the folders that vendored lists in the settings file', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir -p .github third-party/effect',
          `printf '{"vendored": ["third-party"]}' > .github/agent-review.json`,
          "printf '// one\n// two\nconst a = 1\n' > a.ts",
          "printf '// upstream\nconst v = 1\n' > third-party/effect/v.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: {_tag: 'Paths', paths: ['.']}, deliver: 'return'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        expect(run.result.before.files).toEqual([{path: 'a.ts', comments: 2}])
      }),
    }))

  test('a second run replays every Step from its record', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const inRepo = Effect.provideService(Workflow.Directory, cwd)
        const first = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(Effect.map(Workflow.finished), inRepo)
        const replayed = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            inRepo,
            Effect.provideService(Workflow.Records, 'strict')
          )
        expect(replayed.result).toEqual(first.result)
      }),
    }))

  test('Count replays strictly when only Snapshot is selected', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd),
            Effect.provideService(Workflow.Steps, Option.some(['snapshot'])),
            Effect.flip
          )
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          workflow: 'comment-cleanup',
          step: 'count',
        })
      }),
    }))

  test('a WorkingTree run puts only the comments its diff adds in scope', async () =>
    EffectTest.runLive({
      layer: layerWith({
        deletions: [
          {path: 'a.ts', text: '// one'},
          {path: 'b.ts', text: '// old'},
          {path: 'b.ts', text: '// three'},
          {path: 'c.ts', text: '// four'},
        ],
        keeps: [],
        flags: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '// one\\nconst a = 1\\n' > a.ts",
          "printf '// old\\nconst b = 1\\n' > b.ts",
          'git add -A',
          'git commit -q -m init',
          'git switch -q -c feature',
          "printf '// old\\nconst b = 1\\n// three\\n' > b.ts",
          "printf '// four\\n// five\\n' > c.ts",
        ])
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {
              target: {_tag: 'WorkingTree', base: 'main'},
              deliver: 'apply',
            },
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        const files = yield* GitTest.shell({cwd, script: 'cat a.ts b.ts c.ts'})
        expect(run.result.applied.skips).toEqual([
          {path: 'a.ts', text: '// one', reason: 'out-of-scope'},
          {path: 'b.ts', text: '// old', reason: 'out-of-scope'},
        ])
        expect(run.result.before.total).toBe(4)
        expect(files).toBe('// one\nconst a = 1\n// old\nconst b = 1\n// five')
      }),
    }))

  test('a sweep judges in batches, and a resumed run judges only the batch that never finished', async () => {
    const prompts: string[] = []
    let failSecond = true
    const files = Array.from({length: 12}, (_, index) => `f${index + 10}.ts`)
    const resumable = layerAnswering(({prompt}) => {
      prompts.push(prompt)
      const second = prompt.includes('f20.ts')
      if (second && failSecond) {
        failSecond = false
        return undefined
      }
      return {
        deletions: [{path: second ? 'f20.ts' : 'f10.ts', text: '// c'}],
        keeps: [],
        flags: [],
      }
    })
    await EffectTest.runLive({
      layer: resumable,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          ...files.map(file => `printf '// c\\nexport {}\\n' > ${file}`),
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const sweep = {
          target: {_tag: 'Paths', paths: ['.']},
          deliver: 'return',
        } as const
        const inRepo = Effect.provideService(Workflow.Directory, cwd)
        const failed = yield* workflow
          .run({definition: CommentCleanup, input: sweep})
          .pipe(Effect.map(Workflow.finished), inRepo, Effect.flip)
        const resumed = yield* workflow
          .run({definition: CommentCleanup, input: sweep})
          .pipe(Effect.map(Workflow.finished), inRepo)
        expect(failed).toMatchObject({_tag: 'AgentHost.StepIncomplete'})
        expect(prompts).toHaveLength(3)
        expect(prompts[2]).toBe(prompts[1])
        expect(prompts[0]).toContain('- f19.ts')
        expect(prompts[1]).toContain('- f21.ts')
        expect(resumed.result.applied.deletions).toEqual([
          {path: 'f10.ts', text: '// c'},
          {path: 'f20.ts', text: '// c'},
        ])
      }),
    })
  })

  test('a scope with no source file starts no Judge session', async () => {
    const prompts: string[] = []
    await EffectTest.runLive({
      layer: layerAnswering(({prompt}) => {
        prompts.push(prompt)
        return JUDGED
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf '# notes\\n' > notes.md",
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: {_tag: 'Paths', paths: ['.']}, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        expect(prompts).toEqual([])
        expect(run.result.written).toEqual([])
      }),
    })
  })

  test('a Judge session without a valid report fails the run and writes no Judge record', async () =>
    EffectTest.runLive({
      layer: layerAnswering(() => undefined),
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const inRepo = Effect.provideService(Workflow.Directory, cwd)
        const incomplete = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(Effect.map(Workflow.finished), inRepo, Effect.flip)
        const replay = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            inRepo,
            Effect.provideService(Workflow.Records, 'strict'),
            Effect.flip
          )
        expect(incomplete).toMatchObject({
          _tag: 'AgentHost.StepIncomplete',
          agent: 'comment-sicko',
          reason: 'no-report',
        })
        expect(replay).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'judge',
        })
      }),
    }))

  test('a Judge record made under one Profile never replays under the other', async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const inRepo = Effect.provideService(Workflow.Directory, cwd)
        yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            inRepo,
            Effect.provideService(DomainSpecificAgents.Profile, 'local')
          )
        const underCi = yield* workflow
          .run({definition: CommentCleanup, input})
          .pipe(
            Effect.map(Workflow.finished),
            inRepo,
            Effect.provideService(DomainSpecificAgents.Profile, 'ci'),
            Effect.provideService(Workflow.Records, 'strict'),
            Effect.flip
          )
        expect(underCi).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'judge',
        })
      }),
    }))
})
