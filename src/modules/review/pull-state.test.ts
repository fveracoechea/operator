import {describe, expect, test} from 'bun:test'
import {Effect, Layer} from 'effect'

import {BOT, pullRequest} from '../../fixtures/review-markers.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitTest} from '../../lib/git-test.ts'
import {Git, Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {readLiveRound} from './pull-state.ts'

const EMPTY = {reviews: [], threads: [], labels: [], labelEvents: []}

/** GitHub whose pull request 7 is at `head`, or at the head of its checkout. */
function layerWith(head?: Sha) {
  return Layer.mergeAll(
    Git.layer,
    Layer.mock(GitHub, {
      conversation: () => Effect.succeed(EMPTY),
      pullRequest: ({cwd}) =>
        head === undefined
          ? GitTest.shell({cwd, script: 'git rev-parse HEAD'}).pipe(
              Effect.map(sha => ({...pullRequest(), headSha: Sha.make(sha)}))
            )
          : Effect.succeed({...pullRequest(), headSha: head}),
    })
  )
}

/** A clone whose `feature` branch adds a workflow on top of `origin/main`. */
const cloned = Effect.gen(function* () {
  const cwd = yield* GitTest.clone([
    "printf 'a1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
    'git switch -q -c feature',
    'mkdir -p .github/workflows',
    "printf 'on: push\\n' > .github/workflows/ci.yml",
    'git add -A',
    'git commit -q -m workflow',
  ])
  return cwd
})

describe('readLiveRound', () => {
  test("reads the fixed triggers from the publish's own diff against the base branch", async () =>
    EffectTest.runLive({
      layer: layerWith(),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        const live = yield* readLiveRound({cwd, number: 7, bot: BOT})
        expect(live.triggers).toEqual([
          {path: '.github/workflows/ci.yml', reason: 'changes a workflow'},
        ])
      }),
    }))

  test('reads no trigger when the checkout does not hold the head, so the planned ones stay', async () =>
    EffectTest.runLive({
      layer: layerWith(Sha.make('f'.repeat(40))),
      effect: Effect.gen(function* () {
        const cwd = yield* cloned
        const live = yield* readLiveRound({cwd, number: 7, bot: BOT})
        expect(live.triggers).toBeUndefined()
      }),
    }))
})
