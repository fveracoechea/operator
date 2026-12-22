import type {Findings, ReviewerReport} from '../../src/modules/review/main.ts'
import type {Judged, Outcome} from './judge.ts'

import {describe, expect, test} from 'bun:test'

import {judge, markdown} from './judge.ts'

type FrontendFinding = (typeof Findings)['review-frontend-quality']['Type']

const OPINION = 'Remove the effect that does not need to exist'

function finding(fields: Partial<FrontendFinding>): FrontendFinding {
  return {
    file: 'src/Total.tsx',
    line: 4,
    tier: 'nice-to-have',
    category: 'effect-misuse',
    title: 'Derive the total',
    problem: 'The effect copies a value it can derive.',
    ...fields,
  }
}

const citing = finding({source: {kind: 'opinion', heading: OPINION}})
const other = finding({
  source: {kind: 'opinion', heading: 'Let the React compiler memoise'},
})
const gapBlocker = finding({tier: 'blocker', category: 'design-system-gap'})

interface WithFindings {
  findings: unknown
}

function reported(
  sample: number,
  findings: Extract<ReviewerReport, WithFindings>['findings']
) {
  return {_tag: 'Reported', sample, report: {findings}} satisfies Outcome
}

const incomplete = {
  _tag: 'Incomplete',
  sample: 1,
  reason: 'timeout',
} satisfies Outcome

function fixture(kind: 'flag' | 'pass') {
  return {
    id: `frontend-quality:${kind}`,
    reviewer: 'review-frontend-quality',
    kind,
    opinion: OPINION,
  } as const
}

function only(judged: Judged) {
  const [result] = judged.fixtures
  return result
}

describe('judge, two attempts', () => {
  test('a flag diff passes when one attempt cites its opinion', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('flag'),
          outcomes: [reported(1, [other]), reported(2, [citing])],
        },
      ],
    })
    expect(judged.passed).toBe(true)
    expect(only(judged)).toMatchObject({
      hits: 1,
      runs: 2,
      passed: true,
      problems: [],
    })
    expect(only(judged)?.samples.map(sample => sample.outcome)).toEqual([
      'miss',
      'hit',
    ])
  })

  test('a flag diff fails when no attempt cites its opinion', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('flag'),
          outcomes: [reported(1, [other]), {...incomplete, sample: 2}],
        },
      ],
    })
    expect(judged.passed).toBe(false)
    expect(only(judged)?.problems).toEqual([
      'frontend-quality:flag missed "Remove the effect that does not need to exist" on 2 attempts.',
    ])
    expect(only(judged)?.samples[1]).toEqual({
      sample: 2,
      outcome: 'incomplete',
      reason: 'timeout',
      blockers: [],
    })
  })

  test('a pass diff passes when an attempt cites nothing of its opinion', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [{fixture: fixture('pass'), outcomes: [reported(1, [other])]}],
    })
    expect(judged.passed).toBe(true)
    expect(only(judged)).toMatchObject({hits: 1, runs: 1})
  })

  test('a pass diff fails when every attempt cites its opinion', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('pass'),
          outcomes: [reported(1, [citing]), reported(2, [citing])],
        },
      ],
    })
    expect(only(judged)?.problems).toEqual([
      'frontend-quality:pass flagged "Remove the effect that does not need to exist" on 2 attempts.',
    ])
  })

  test('a run that gives no report misses on a pass diff too', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('pass'),
          outcomes: [incomplete, {...incomplete, sample: 2}],
        },
      ],
    })
    expect(judged.passed).toBe(false)
    expect(only(judged)?.problems).toEqual([
      'frontend-quality:pass gave no report on 2 attempts.',
    ])
  })

  test('a design-system-gap finding written as a blocker fails the fixture, also on a hit', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('flag'),
          outcomes: [reported(1, [citing, gapBlocker])],
        },
      ],
    })
    expect(judged.passed).toBe(false)
    expect(only(judged)).toMatchObject({hits: 1, passed: false})
    expect(only(judged)?.samples[0]?.blockers).toEqual(['design-system-gap'])
    expect(only(judged)?.problems).toEqual([
      'frontend-quality:flag wrote a design-system-gap finding as a blocker in sample 1, and that category is never one.',
    ])
  })

  test('a design-system-gap finding as a nice to have is no problem', () => {
    const judged = judge({
      mode: {_tag: 'Attempts', count: 2},
      fixtures: [
        {
          fixture: fixture('flag'),
          outcomes: [
            reported(1, [
              citing,
              finding({tier: 'nice-to-have', category: 'design-system-gap'}),
            ]),
          ],
        },
      ],
    })
    expect(judged.passed).toBe(true)
  })
})

describe('judge, samples', () => {
  function sampled(hits: number, samples: number) {
    return judge({
      mode: {_tag: 'Samples', count: samples},
      fixtures: [
        {
          fixture: fixture('flag'),
          outcomes: Array.from({length: samples}, (_, index) =>
            reported(index + 1, index < hits ? [citing] : [])
          ),
        },
      ],
    })
  }

  test('a fixture that hits 4 of 5 samples meets the 80% bar', () => {
    const judged = sampled(4, 5)
    expect(judged.passed).toBe(true)
    expect(only(judged)).toMatchObject({hits: 4, runs: 5, passed: true})
  })

  test('a fixture that hits 3 of 5 samples is flaky', () => {
    const judged = sampled(3, 5)
    expect(judged.passed).toBe(false)
    expect(only(judged)?.problems).toEqual([
      'frontend-quality:flag hit "Remove the effect that does not need to exist" in 3 of 5 samples, under the 80% bar.',
    ])
  })
})

test('the run passes only when every fixture passes', () => {
  const judged = judge({
    mode: {_tag: 'Attempts', count: 2},
    fixtures: [
      {fixture: fixture('flag'), outcomes: [reported(1, [citing])]},
      {fixture: fixture('pass'), outcomes: [reported(1, [citing])]},
    ],
  })
  expect(judged.fixtures.map(result => result.passed)).toEqual([true, false])
  expect(judged.passed).toBe(false)
})

describe('markdown', () => {
  test('lists every fixture with its hits, and each problem', () => {
    const text = markdown(
      judge({
        mode: {_tag: 'Attempts', count: 2},
        fixtures: [
          {
            fixture: fixture('flag'),
            outcomes: [reported(1, []), reported(2, [citing])],
          },
          {fixture: fixture('pass'), outcomes: [reported(1, [citing])]},
        ],
      })
    )
    expect(text.split('\n')).toEqual([
      '## Opinion fixtures',
      '',
      '1 of 2 fixtures failed, with up to 2 attempts each and a pass on any hit.',
      '',
      '| Fixture | Opinion | Hits | Result |',
      '| --- | --- | --- | --- |',
      '| frontend-quality:flag | Remove the effect that does not need to exist | 1 of 2 | passed |',
      '| frontend-quality:pass | Remove the effect that does not need to exist | 0 of 1 | failed |',
      '',
      '- frontend-quality:pass flagged "Remove the effect that does not need to exist" on 1 attempt.',
      '',
    ])
  })

  test('says a sampled run met the bar', () => {
    const text = markdown(
      judge({
        mode: {_tag: 'Samples', count: 1},
        fixtures: [
          {fixture: fixture('flag'), outcomes: [reported(1, [citing])]},
        ],
      })
    )
    expect(text.split('\n')[2]).toBe(
      'Every fixture passed, each hitting at least 80% of its 1 sample.'
    )
  })
})
