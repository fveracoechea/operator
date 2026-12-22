import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {FIXTURE_IDS, SmokeSet} from './smoke-set.ts'

const IDS = [
  'correctness:flag',
  'correctness:pass',
  'frontend-quality:flag',
  'frontend-quality:pass',
  'architecture:flag',
  'architecture:pass',
  'performance:flag',
  'performance:pass',
  'accessibility:flag',
  'accessibility:pass',
]

describe('SmokeSet', () => {
  test('holds one flag and one pass fixture for each Reviewer, with the heading of its opinion', async () =>
    EffectTest.run({
      layer: Skills.layer,
      effect: Effect.gen(function* () {
        const fixtures = yield* SmokeSet.load
        expect(fixtures.map(({id}) => id)).toEqual(IDS)
        expect(
          fixtures
            .filter(({kind}) => kind === 'flag')
            .map(({reviewer, opinion}) => [reviewer, opinion])
        ).toEqual([
          ['review-correctness', "Render dates on the viewer's clock and zone"],
          [
            'review-frontend-quality',
            'Remove the effect that does not need to exist',
          ],
          [
            'review-architecture',
            'Import from the file that defines the code, not through a barrel',
          ],
          [
            'review-performance',
            'Refetch a rare event on window focus, not by polling',
          ],
          ['review-accessibility', 'Never let color carry meaning alone'],
        ])
      }),
    }))

  test('picks the fixtures a list names, in the order of the smoke set', async () =>
    EffectTest.run({
      layer: Skills.layer,
      effect: Effect.gen(function* () {
        const fixtures = yield* SmokeSet.load
        const picked = SmokeSet.pick({
          fixtures,
          ids: ['performance:pass', 'correctness:flag'],
        })
        expect(picked.map(({id}) => id)).toEqual([
          'correctness:flag',
          'performance:pass',
        ])
      }),
    }))

  test('names its fixtures by Reviewer folder and kind', () => {
    expect(FIXTURE_IDS).toEqual(IDS)
  })
})
