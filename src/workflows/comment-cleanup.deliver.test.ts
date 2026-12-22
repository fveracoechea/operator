import type {Judged} from '../modules/comment-sicko/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schema} from 'effect'

import {layerAnswering, layerWith, repo} from '../fixtures/comment-cleanup.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {CommentCleanup} from './comment-cleanup.ts'

const JUDGED: Judged = {
  deletions: [{path: 'a.ts', text: '// one'}],
  keeps: [],
  flags: [
    {
      path: 'a.ts',
      symbol: 'a',
      comment: '// two',
      kind: 'rename',
      reason: 'The name should say it.',
    },
  ],
}

const sweep = {_tag: 'Paths', paths: ['a.ts', 'b.ts']} as const

const CLEANED = '// two\nconst a = 1\n'

describe('CommentCleanup Apply', () => {
  test('skips and lists each deletion it cannot place, outside the scope, or on a directive, legal comment, knip tag or suppression', async () =>
    EffectTest.runLive({
      layer: layerWith({
        deletions: [
          {path: 'd.ts', text: '// noise'},
          {path: 'd.ts', text: '// oxlint-disable-next-line no-console -- cli'},
          {path: 'd.ts', text: '/*! MIT */'},
          {path: 'd.ts', text: '/** @public */'},
          {path: 'd.ts', text: '// prettier-ignore'},
          {path: 'd.ts', text: '// not in the file'},
          {path: 'b.ts', text: '// elsewhere'},
        ],
        keeps: [],
        flags: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          [
            "printf '/*! MIT */\\n// noise\\n/** @public */\\nexport const d = 1\\n",
            '// prettier-ignore\\nconst m = [1,  2]\\n',
            "// oxlint-disable-next-line no-console -- cli\\nconsole.log(m)\\n' > d.ts",
          ].join(''),
          "printf '// elsewhere\\n' > b.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: {_tag: 'Paths', paths: ['d.ts']}, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        const text = yield* GitTest.shell({cwd, script: 'cat d.ts'})
        expect(run.result.applied.deletions).toEqual([
          {path: 'd.ts', text: '// noise'},
        ])
        expect(run.result.applied.skips.map(({reason}) => reason)).toEqual([
          'suppression',
          'legal',
          'knip-tag',
          'directive',
          'unplaceable',
          'out-of-scope',
        ])
        expect(text).not.toContain('// noise')
        expect(text.split('\n')).toHaveLength(7)
      }),
    }))
})

describe('CommentCleanup Verify', () => {
  test('a deletion that changes code fails the run and delivers nothing', async () =>
    EffectTest.runLive({
      layer: layerWith({
        deletions: [{path: 's.ts', text: '/* x */'}],
        keeps: [],
        flags: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'printf "export const s = \'/* x */\'\\n" > s.ts',
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: {_tag: 'Paths', paths: ['s.ts']}, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd),
            Effect.flip
          )
        const status = yield* GitTest.shell({cwd, script: 'git status --short'})
        expect(error).toMatchObject({
          _tag: 'CommentSicko.NotCommentsOnly',
          files: [{path: 's.ts', reason: 'code-changed'}],
        })
        expect(status).toBe('')
      }),
    }))
})

describe('CommentCleanup Deliver', () => {
  test('apply puts the verified patch on the working tree and writes patch.diff and flags.md', async () =>
    EffectTest.runLive({
      layer: layerWith(JUDGED),
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: sweep, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        const diff = yield* GitTest.shell({cwd, script: 'git diff -U0'})
        const patch = yield* Files.readText(`${run.folder}/patch.diff`)
        const flags = yield* Files.readText(`${run.folder}/flags.md`)
        expect(run.result.written).toEqual(['a.ts'])
        expect(diff).toEndWith('@@ -1 +0,0 @@\n-// one')
        expect(Option.getOrThrow(patch)).toContain('-// one\n')
        expect(Option.getOrThrow(flags)).toContain('## `a` in `a.ts`')
      }),
    }))

  test('return leaves the working tree alone, and its patch.diff applies cleanly', async () =>
    EffectTest.runLive({
      layer: layerWith(JUDGED),
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: sweep, deliver: 'return'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd)
          )
        const status = yield* GitTest.shell({cwd, script: 'git status --short'})
        yield* GitTest.shell({
          cwd,
          script: `git apply ${run.folder}/patch.diff`,
        })
        const applied = yield* Files.readText(`${cwd}/a.ts`)
        expect(run.result.written).toEqual([])
        expect(status).toBe('')
        expect(applied).toEqual(Option.some(CLEANED))
      }),
    }))

  test('apply refuses to write a file that changed since the snapshot', async () => {
    const checkout = {cwd: ''}
    const editing = layerAnswering(() => {
      const path = `${checkout.cwd}/a.ts`
      Bun.spawnSync(['bash', '-c', `printf '// mine\\n' >> ${path}`])
      return JUDGED
    })
    await EffectTest.runLive({
      layer: editing,
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        checkout.cwd = cwd
        const workflow = yield* Workflow
        const error = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: sweep, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd),
            Effect.flip
          )
        const text = yield* Files.readText(`${cwd}/a.ts`)
        expect(error).toMatchObject({
          _tag: 'CommentSicko.FilesChanged',
          files: ['a.ts'],
        })
        expect(text).toEqual(
          Option.some('// one\n// two\nconst a = 1\n// mine\n')
        )
      }),
    })
  })

  test('apply from a subfolder of the repo writes the files at the repo root', async () =>
    EffectTest.runLive({
      layer: layerWith({
        deletions: [{path: 'sub/c.ts', text: '// one'}],
        keeps: [],
        flags: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          'mkdir sub',
          "printf '// one\\nconst c = 1\\n' > sub/c.ts",
          'git add -A',
          'git commit -q -m init',
        ])
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {
              target: {_tag: 'Paths', paths: ['c.ts']},
              deliver: 'apply',
            },
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, `${cwd}/sub`)
          )
        const text = yield* Files.readText(`${cwd}/sub/c.ts`)
        expect(run.result.written).toEqual(['sub/c.ts'])
        expect(text).toEqual(Option.some('const c = 1\n'))
      }),
    }))

  test('Deliver is a Step keyed by its delivery, so a strict run after a returned one has no record to apply from', async () =>
    EffectTest.runLive({
      layer: layerWith(JUDGED),
      effect: Effect.gen(function* () {
        const cwd = yield* repo()
        const workflow = yield* Workflow
        const inRepo = Effect.provideService(Workflow.Directory, cwd)
        yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: sweep, deliver: 'return'},
          })
          .pipe(Effect.map(Workflow.finished), inRepo)
        const error = yield* workflow
          .run({
            definition: CommentCleanup,
            input: {target: sweep, deliver: 'apply'},
          })
          .pipe(
            Effect.map(Workflow.finished),
            inRepo,
            Effect.provideService(Workflow.Records, 'strict'),
            Effect.flip
          )
        const status = yield* GitTest.shell({cwd, script: 'git status --short'})
        expect(error).toMatchObject({
          _tag: 'Workflow.StepRecordMissing',
          step: 'deliver',
        })
        expect(status).toBe('')
      }),
    }))

  test('an input that leaves deliver out applies', async () =>
    EffectTest.runLive({
      layer: layerWith(JUDGED),
      effect: Effect.gen(function* () {
        const input = yield* Schema.decodeEffect(CommentCleanup.input)({
          target: sweep,
        })
        expect(input.deliver).toBe('apply')
      }),
    }))
})
