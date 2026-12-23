import type {AdrChanges, AdrEntry, CriticFinding} from './main.ts'

import {describe, expect, test} from 'bun:test'

import {Sha} from '../git/main.ts'
import {Adr, Outcome} from './main.ts'

const CHANGES: AdrChanges = {
  head: Sha.make('a'.repeat(40)),
  base: Sha.make('b'.repeat(40)),
  changes: [
    {status: 'modified', path: 'docs/adr/0001-one.md'},
    {status: 'added', path: 'docs/adr/0003-three.md'},
  ],
  diff: '',
}

const NOTE: CriticFinding = {
  severity: 'note',
  check: 'house-shape',
  quote: 'Caching sessions',
  requires: 'A title that states the decision.',
}

const BLOCKER: CriticFinding = {
  severity: 'blocking',
  check: 'rename-test',
  quote: 'src/cache.ts holds the cache.',
  requires: 'A Decision that names no file.',
}

const GAP: AdrEntry = {
  path: 'docs/adr',
  findings: [
    {
      severity: 'blocking',
      check: 'numbering',
      quote: '0001, 0003',
      requires:
        'ADRs are numbered from 0001 with no gaps, and 0002 is missing.',
    },
  ],
}

const JUDGED = [
  {path: 'docs/adr/0001-one.md', findings: []},
  {path: 'docs/adr/0003-three.md', findings: []},
]

describe('Adr.conclude', () => {
  test('passes when no finding blocks, with an entry for every changed ADR', () => {
    expect(
      Adr.conclude({
        changes: CHANGES,
        numbering: [],
        report: {
          adrs: [
            {path: 'docs/adr/0001-one.md', findings: []},
            {path: 'docs/adr/0003-three.md', findings: [NOTE]},
          ],
        },
      })
    ).toEqual(
      Outcome.cases.Pass.make({
        adrs: [
          {path: 'docs/adr/0001-one.md', findings: []},
          {path: 'docs/adr/0003-three.md', findings: [NOTE]},
        ],
      })
    )
  })

  test('fails exactly when a finding of the adr-critic blocks', () => {
    const outcome = Adr.conclude({
      changes: CHANGES,
      numbering: [],
      report: {
        adrs: [
          {path: 'docs/adr/0001-one.md', findings: [BLOCKER]},
          {path: 'docs/adr/0003-three.md', findings: []},
        ],
      },
    })
    expect(outcome._tag).toBe('Fail')
  })

  test('did not complete when the adr-critic left a changed ADR out of its report', () => {
    expect(
      Adr.conclude({
        changes: CHANGES,
        numbering: [],
        report: {adrs: [{path: 'docs/adr/0003-three.md', findings: [NOTE]}]},
      })
    ).toEqual(
      Outcome.cases.NotRun.make({
        reason:
          "The adr-critic's report has no entry for docs/adr/0001-one.md, so nobody judged that file.",
      })
    )
  })

  test('names every changed ADR the report left out, whatever the numbering found', () => {
    expect(
      Adr.conclude({changes: CHANGES, numbering: [GAP], report: {adrs: []}})
    ).toEqual(
      Outcome.cases.NotRun.make({
        reason:
          "The adr-critic's report has no entry for docs/adr/0001-one.md, docs/adr/0003-three.md, so nobody judged those files.",
      })
    )
  })

  test('fails on a blocking numbering finding, listed after the changed ADRs', () => {
    expect(
      Adr.conclude({
        changes: CHANGES,
        numbering: [GAP],
        report: {adrs: JUDGED},
      })
    ).toEqual(
      Outcome.cases.Fail.make({
        adrs: [
          {path: 'docs/adr/0001-one.md', findings: []},
          {path: 'docs/adr/0003-three.md', findings: []},
          GAP,
        ],
      })
    )
  })

  test('puts the numbering findings on a file before the adr-critic ones', () => {
    const header = {
      severity: 'blocking',
      check: 'numbering',
      quote: '# ADR-0004: Three',
      requires: 'The title line is "# ADR-0003: <the decision>".',
    } as const
    const outcome = Adr.conclude({
      changes: CHANGES,
      numbering: [{path: 'docs/adr/0003-three.md', findings: [header]}],
      report: {
        adrs: [
          {path: 'docs/adr/0001-one.md', findings: []},
          {path: 'docs/adr/0003-three.md', findings: [NOTE]},
        ],
      },
    })
    expect(outcome._tag === 'Fail' && outcome.adrs[1]?.findings).toEqual([
      header,
      NOTE,
    ])
  })
})

describe('Adr.markdown', () => {
  test('writes every finding, notes included, as the run folder report', () => {
    expect(
      Adr.markdown(
        Outcome.cases.Pass.make({
          adrs: [
            {path: 'docs/adr/0001-one.md', findings: []},
            {path: 'docs/adr/0003-three.md', findings: [NOTE]},
          ],
        })
      )
    ).toBe(
      [
        '# ADR review',
        '',
        'Passes, with 1 note.',
        '',
        '### docs/adr/0001-one.md',
        '',
        'No findings.',
        '',
        '### docs/adr/0003-three.md',
        '',
        '- **Note** (house shape): "Caching sessions". A title that states the decision.',
        '',
      ].join('\n')
    )
  })

  test('says why a review did not complete, with no credential in it', () => {
    expect(
      Adr.markdown(
        Outcome.cases.NotRun.make({
          reason: 'The host failed with sk-ant-api03-secret-value.',
        })
      )
    ).toBe(
      '# ADR review\n\nDid not complete: The host failed with \\[redacted\\].\n'
    )
  })
})

describe('Adr.summary', () => {
  test.each([
    [
      Outcome.cases.NoChanges.make({}),
      'adr-review: no-changes, nothing under docs/adr changed.',
    ],
    [
      Outcome.cases.Skipped.make({reason: 'A fork.'}),
      'adr-review: skipped. A fork.',
    ],
    [
      Outcome.cases.NotRun.make({reason: 'No report.'}),
      'adr-review: not-run. No report.',
    ],
    [
      Outcome.cases.Pass.make({adrs: [{path: 'a.md', findings: [NOTE]}]}),
      'adr-review: pass, 1 note on 1 file.',
    ],
    [
      Outcome.cases.Fail.make({
        adrs: [
          {path: 'a.md', findings: [BLOCKER, NOTE]},
          {path: 'b.md', findings: [BLOCKER]},
        ],
      }),
      'adr-review: fail, 2 blocking findings and 1 note on 2 files.',
    ],
  ])('names the outcome %#', (outcome, line) => {
    expect(Adr.summary({name: 'adr-review', outcome})).toBe(line)
  })

  test('fails the check on a failure or a review that did not complete', () => {
    expect(
      [
        Outcome.cases.NoChanges.make({}),
        Outcome.cases.Skipped.make({reason: 'A fork.'}),
        Outcome.cases.NotRun.make({reason: 'No report.'}),
        Outcome.cases.Pass.make({adrs: []}),
        Outcome.cases.Fail.make({adrs: []}),
      ].map(outcome => Adr.failsCheck(outcome))
    ).toEqual([false, false, true, false, true])
  })
})

describe('Adr.redacted', () => {
  test('takes every secret and credential out of the report text', () => {
    expect(
      Adr.redacted({
        report: {
          adrs: [
            {
              path: 'docs/adr/0001-one.md',
              findings: [
                {
                  ...NOTE,
                  quote: 'The key is hunter2-very-secret.',
                  requires: 'No token ghp_abcdefghijklmnopqrstuvwxyz0123.',
                },
              ],
            },
          ],
        },
        secrets: ['hunter2-very-secret'],
      })
    ).toEqual({
      adrs: [
        {
          path: 'docs/adr/0001-one.md',
          findings: [
            {
              ...NOTE,
              quote: 'The key is [redacted].',
              requires: 'No token [redacted].',
            },
          ],
        },
      ],
    })
  })
})
