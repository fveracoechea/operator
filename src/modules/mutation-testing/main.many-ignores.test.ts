import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {
  consumer,
  mutate,
  shell,
  STRYKER,
  survivorLines,
  WEAK_TEST,
} from '../../fixtures/mutation-testing.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {MutationTesting} from './main.ts'

const {layer} = MutationTesting

/** Enough dangling links that their ignore patterns pass any argument limit. */
const LINKS = [
  'mkdir links',
  `perl -e 'symlink("/nowhere", "links/" . ("l" x 200) . "-$_") for 1..5500'`,
]

describe('MutationTesting.run, in a tree with very many files Stryker cannot copy', () => {
  test(
    'still runs Stryker, which reads its ignore patterns from a file',
    async () =>
      EffectTest.runLive({
        layer,
        effect: Effect.gen(function* () {
          const root = yield* consumer({'src/adult.test.ts': WEAK_TEST})
          yield* shell({root, script: LINKS})
          const {stdout} = yield* mutate({root, files: ['src/adult.ts']})
          expect(survivorLines(stdout)).toContain('2')
        }),
      }),
    STRYKER
  )
})
