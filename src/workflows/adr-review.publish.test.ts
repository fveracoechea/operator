import type {Script} from '../fixtures/adr-review.ts'
import type {GhInput, GhResult} from '../modules/github/main.ts'

import {afterEach, describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  ADDS_THREE,
  BLOCKER,
  BOT,
  MARKER,
  conversationGh,
  project,
  reviewLayer,
} from '../fixtures/adr-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Sha} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from './adr-review.ts'

const HEAD = Sha.make('0123456789abcdef0123456789abcdef01234567')

const TARGET = {_tag: 'WorkingTree', base: 'main'} as const

const INPUT = {target: TARGET, publish: {number: 42, head: HEAD}} as const

const FAILS: Script = {
  report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}]},
}

const SECRET_NAME = 'ADR_REVIEW_TEST_TOKEN'

const SECRET = 'correct-horse-battery-staple'

interface JobInput {
  readonly cwd: string
  readonly gh: (input: GhInput) => Effect.Effect<GhResult>
  readonly input?: typeof AdrReview.input.Type
}

/** One run of the Workflow in `cwd` that selects every Step, under `ci`. */
const job = Effect.fn('AdrReviewPublishTest.job')(function* (input: JobInput) {
  const {cwd, gh} = input
  const workflow = yield* Workflow
  return yield* workflow
    .run({definition: AdrReview, input: input.input ?? INPUT})
    .pipe(
      Effect.map(Workflow.finished),
      Effect.provideService(Workflow.Directory, cwd),
      Effect.provideService(Workflow.Steps, Option.none()),
      Effect.provideService(GitHub.Gh, gh),
      Effect.provideService(DomainSpecificAgents.Profile, 'ci')
    )
})

afterEach(() => {
  delete Bun.env[SECRET_NAME]
})

describe('the adr-review Workflow publishing', () => {
  test('reads the pull request again on a second run, never from the record of the first', async () =>
    EffectTest.runLive({
      layer: reviewLayer({script: FAILS, calls: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const first = conversationGh([])
        const created = yield* job({cwd, gh: first.gh})
        const posted = first.writes[0]?.body ?? ''
        const second = conversationGh([{id: 7, user: BOT, body: posted}])
        const again = yield* job({cwd, gh: second.gh})
        const third = conversationGh([
          {id: 7, user: BOT, body: `## ADR review\n\nstale\n\n${MARKER}`},
        ])
        const edited = yield* job({cwd, gh: third.gh})
        expect([
          created.result.published,
          again.result.published,
          edited.result.published,
        ]).toEqual(['created', 'unchanged', 'updated'])
        expect(third.writes.map(({method}) => method)).toEqual(['PATCH'])
      }),
    }))

  test('leaves the comment alone when the pull request moved past the reviewed commit', async () =>
    EffectTest.runLive({
      layer: reviewLayer({script: FAILS, calls: []}),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const moved = conversationGh([], 'f'.repeat(40))
        const {result} = yield* job({cwd, gh: moved.gh})
        expect(result.outcome._tag).toBe('Fail')
        expect(result.published).toBe('none')
        expect(moved.writes).toEqual([])
      }),
    }))

  test('says why the adr-critic did not judge with no value of an env secret in it', async () => {
    Bun.env[SECRET_NAME] = SECRET
    await EffectTest.runLive({
      layer: reviewLayer({
        script: {hostFailed: `the server printed ${SECRET} and stopped`},
        calls: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const {result} = yield* job({
          cwd,
          gh: conversationGh([]).gh,
          input: {target: TARGET},
        })
        expect(result.outcome).toEqual({
          _tag: 'NotRun',
          reason:
            'The embedded OpenCode host failed to start: the server printed [redacted] and stopped',
        })
      }),
    })
  })
})
