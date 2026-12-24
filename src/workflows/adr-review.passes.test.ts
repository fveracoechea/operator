import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import fixture from '../../tooling/contract/fixtures/adr-review-failure.json' with {type: 'json'}
import {
  ADDS_THREE,
  BLOCKER,
  conversationGh,
  MARKER,
  NOTE,
  project,
  reviewLayer,
} from '../fixtures/adr-review.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Sha} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from './adr-review.ts'

const LATER = Sha.make('0123456789abcdef0123456789abcdef01234567')

const INPUT = {
  target: {_tag: 'WorkingTree', base: 'main'},
  publish: {number: 42, head: LATER},
} as const

interface JobInput {
  readonly cwd: string
  readonly gh: ReturnType<typeof conversationGh>['gh']
  readonly steps: readonly string[]
  readonly handOff: boolean
}

function job(input: JobInput) {
  const {cwd, gh, steps, handOff} = input
  return Effect.gen(function* () {
    const workflow = yield* Workflow
    return yield* workflow
      .run({definition: AdrReview, input: INPUT})
      .pipe(
        Effect.provideService(Workflow.Directory, cwd),
        Effect.provideService(Workflow.Steps, Option.some(steps)),
        Effect.provideService(Workflow.HandOff, handOff),
        Effect.provideService(GitHub.Gh, gh),
        Effect.provideService(DomainSpecificAgents.Profile, 'ci')
      )
  })
}

type JobsInput = Omit<JobInput, 'steps' | 'handOff'>

/**
 * The review job, then the poster job that publishes from its records, on a
 * pull request that holds the step-0 fixture's failure comment, which today's
 * poster wrote and the new Publish must keep editing (merge gate 1).
 */
const jobs = Effect.fn('AdrReviewPassesTest.jobs')(function* (
  input: JobsInput
) {
  yield* job({
    ...input,
    steps: ['diff', 'numbering', 'judge'],
    handOff: true,
  })
  return yield* job({...input, steps: ['publish'], handOff: false}).pipe(
    Effect.map(Workflow.finished)
  )
})

describe('the step-0 ADR review failure comment', () => {
  test('is edited to "Passes" by the new Publish on a later commit', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const fake = conversationGh([fixture.comment])
    await EffectTest.runLive({
      layer: reviewLayer({
        script: {
          report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [NOTE]}]},
        },
        calls,
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        const {result} = yield* jobs({cwd, gh: fake.gh})
        expect(result.published).toBe('updated')
      }),
    })
    expect(fake.writes).toEqual([
      {
        method: 'PATCH',
        path: `repos/{owner}/{repo}/issues/comments/${fixture.comment.id}`,
        body: `## ADR review\n\nPasses as of \`0123456\`.\n\n${MARKER}`,
      },
    ])
  })

  test('is edited in place by a new failure, never left beside a second comment', async () => {
    const fake = conversationGh([fixture.comment])
    await EffectTest.runLive({
      layer: reviewLayer({
        script: {
          report: {
            adrs: [{path: 'docs/adr/0003-three.md', findings: [BLOCKER]}],
          },
        },
        calls: [],
      }),
      effect: Effect.gen(function* () {
        const cwd = yield* project(ADDS_THREE)
        yield* jobs({cwd, gh: fake.gh})
      }),
    })
    expect(fake.writes.map(({method, path}) => `${method} ${path}`)).toEqual([
      `PATCH repos/{owner}/{repo}/issues/comments/${fixture.comment.id}`,
    ])
  })
})
