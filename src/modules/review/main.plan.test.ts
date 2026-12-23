import type {Settings} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger} from 'effect'

import {EffectTest} from '../../lib/effect-test.ts'
import {AgentHost} from '../agent-host/main.ts'
import {CommentSicko} from '../comment-sicko/main.ts'
import {Git} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {MutationTesting} from '../mutation-testing/main.ts'
import {ReviewTarget} from '../review-target/main.ts'
import {Review} from './main.ts'

const layer = Review.layerNoDeps.pipe(
  Layer.provide([
    Layer.mock(AgentHost, {}),
    Layer.mock(CommentSicko, {}),
    Layer.mock(ReviewTarget, {}),
    Layer.mock(Git, {}),
    Layer.mock(GitHub, {}),
    Layer.mock(MutationTesting, {}),
  ])
)

const FILES = [
  {path: 'src/form.tsx', ranges: [{start: 3, end: 9}]},
  {path: 'src/api.ts', ranges: [{start: 1, end: 2}]},
  {
    path: 'repos/effect/packages/effect/src/Effect.ts',
    ranges: [{start: 1, end: 1}],
  },
]

const SETTINGS: Settings = {
  vendored: ['repos'],
  'project-context': 'A TanStack Start app.',
  'accessibility-project-context':
    'Every control is a design system component.',
  'review-correctness': {skills: ['unthrown'], docs: ['docs/errors.md']},
  'review-architecture': {docs: ['CODE_STYLE.md']},
  adrs: {
    'docs/adr/0030-phased-state.md': {
      paths: ['**/*.tsx'],
      reviewers: ['review-frontend-quality', 'review-architecture'],
    },
    'docs/adr/0031-sql.md': {
      paths: ['db/**'],
      reviewers: ['review-correctness'],
    },
    'docs/adr/0032-vendored.md': {
      paths: ['repos/**'],
      reviewers: ['review-correctness'],
    },
  },
}

const plan = Effect.fn('ReviewPlanTest.plan')(function* (settings: Settings) {
  const review = yield* Review
  return yield* review.plan({files: FILES, settings})
})

describe('Review.plan', () => {
  test('every Reviewer reviews the whole diff, and none of it under a folder that vendored lists', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan(SETTINGS)
        expect(planned.files).toEqual(FILES.slice(0, 2))
        expect(planned.reviewers.map(({reviewer}) => reviewer)).toEqual(
          Review.roster.map(({id}) => id)
        )
      }),
    }))

  test("each Reviewer's guidance is the skills and docs its settings name, as pointers", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan(SETTINGS)
        expect(planned.reviewers[0]).toEqual({
          reviewer: 'review-correctness',
          skills: ['unthrown'],
          docs: ['docs/errors.md'],
          adrs: [],
          context: 'A TanStack Start app.',
        })
        expect(planned.reviewers[2]).toMatchObject({
          reviewer: 'review-architecture',
          skills: [],
          docs: ['CODE_STYLE.md'],
        })
      }),
    }))

  test('the accessibility Reviewer gets its own project context', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan(SETTINGS)
        expect(planned.reviewers[4]?.context).toBe(
          'Every control is a design system component.'
        )
      }),
    }))

  test('an ADR applies to the Reviewers it names when a changed path matches its paths', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan(SETTINGS)
        const adrs = Object.fromEntries(
          planned.reviewers.map(({reviewer, adrs: applied}) => [
            reviewer,
            applied,
          ])
        )
        expect(adrs).toEqual({
          'review-correctness': [],
          'review-frontend-quality': ['docs/adr/0030-phased-state.md'],
          'review-architecture': ['docs/adr/0030-phased-state.md'],
          'review-performance': [],
          'review-accessibility': [],
        })
      }),
    }))

  test('a project with no settings plans every Reviewer with no guidance of its own', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan({})
        expect(planned.reviewers[1]).toEqual({
          reviewer: 'review-frontend-quality',
          skills: [],
          docs: [],
          adrs: [],
        })
      }),
    }))

  test('no Reviewer reviews a lockfile, a snapshot or a source map, at any depth', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const review = yield* Review
        const ranges = [{start: 1, end: 3}]
        const planned = yield* review.plan({
          files: [
            'bun.lock',
            'bun.lockb',
            'pkg/yarn.lock',
            'pkg/package-lock.json',
            'pnpm-lock.yaml',
            'src/__snapshots__/app.test.ts.snap',
            'src/__snapshots__/app.txt',
            'dist/app.js.map',
            'src/lock.ts',
            'src/map.ts',
          ].map(path => ({path, ranges})),
          settings: {},
        })
        expect(planned.files.map(({path}) => path)).toEqual([
          'src/lock.ts',
          'src/map.ts',
        ])
      }),
    }))

  test('a project that lists no vendored folder has its own repos/ folder reviewed', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const planned = yield* plan({})
        expect(planned.files).toEqual(FILES)
      }),
    }))

  test('says how many changed files it leaves out as vendored', async () => {
    const logged: unknown[] = []
    const logger = Logger.make(({message}) => logged.push(message))
    await EffectTest.run({
      layer: Layer.merge(layer, Logger.layer([logger])),
      effect: Effect.gen(function* () {
        yield* plan(SETTINGS)
        expect(logged.flat()).toEqual([
          'The review leaves out 1 changed file under the folders that vendored lists in .github/agent-review.json.',
        ])
      }),
    })
  })
})
