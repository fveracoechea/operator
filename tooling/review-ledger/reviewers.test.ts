import {describe, expect, test} from 'bun:test'

import {BOT, answer, defect, finding, pull, thread} from './fixture.ts'
import {THRESHOLDS, ledgerOf} from './ledger.ts'
import {reviewersOf, reviewersText} from './reviewers.ts'
import {linkedOnly} from './rules.ts'

describe('count every finding, also one that cites no rule', () => {
  test('a thread left open with no answer and no reply from the author, on a merged or closed pull request, is ignored', () => {
    const open = {resolved: false, resolvedBy: undefined}
    const rows = reviewersOf(
      [
        pull(1, [thread(1, {...open, comments: [finding()]})]),
        pull(2, [thread(2, {...open, comments: [finding()]})], {
          merged: false,
        }),
        pull(3, [
          thread(3, {
            ...open,
            comments: [
              finding(),
              {author: 'author', url: 'r', body: 'Renamed it.'},
            ],
          }),
        ]),
        pull(4, [thread(4, {...open, comments: [finding()]})], {
          merged: false,
          closed: false,
        }),
      ],
      BOT,
      linkedOnly
    )
    expect(rows).toMatchObject([{findings: 4, ignored: 2, fixed: 0}])
  })

  test('a finding with no rule counts under its reviewer and category, and opens no proposal', () => {
    const {lint} = THRESHOLDS
    const pulls = Array.from({length: lint.count}, (_, i) =>
      pull(i + 1, [
        thread(i + 1, {comments: [defect('logic-bug'), answer('fixed')]}),
      ])
    )
    expect(ledgerOf(pulls, BOT, linkedOnly)).toEqual([])
    expect(reviewersOf(pulls, BOT, linkedOnly)).toEqual([
      {
        reviewer: 'review-correctness',
        category: 'logic-bug',
        rule: false,
        findings: lint.count,
        fixed: lint.count,
        disputed: 0,
        ignored: 0,
      },
    ])
  })

  test('a marker posted before the marker held a category still parses, and counts under the unknown category', () => {
    const marker =
      '<!-- agent-review:finding {"reviewer":"review-correctness","fingerprint":"bbbbbbbbbbbb","tier":"blocker","title":"Retry loop never stops"} -->'
    const old = {
      ...defect(),
      body: `**Blocker: Retry loop never stops**\n\n${marker}`,
    }
    expect(
      reviewersOf(
        [
          pull(1, [
            thread(1, {
              resolved: false,
              resolvedBy: undefined,
              comments: [old],
            }),
          ]),
        ],
        BOT,
        linkedOnly
      )
    ).toEqual([
      {
        reviewer: 'review-correctness',
        category: 'unknown',
        rule: false,
        findings: 1,
        fixed: 0,
        disputed: 0,
        ignored: 1,
      },
    ])
  })

  test('the summary has a table of findings per reviewer by outcome, and a table of the findings with no rule', () => {
    const pulls = [
      pull(1, [
        thread(1),
        thread(2, {comments: [defect('logic-bug'), answer('disputed')]}),
        thread(3, {
          resolved: false,
          resolvedBy: undefined,
          comments: [defect()],
        }),
      ]),
    ]
    const text = reviewersText(reviewersOf(pulls, BOT, linkedOnly))
    expect(text).toContain(
      [
        '| Reviewer | Findings | Fixed | Disputed | Ignored |',
        '| --- | --- | --- | --- | --- |',
        '| review-architecture | 1 | 1 | 0 | 0 |',
        '| review-correctness | 2 | 0 | 1 | 1 |',
      ].join('\n')
    )
    expect(text).toContain(
      [
        '| Reviewer | Category | Findings | Fixed | Disputed | Ignored |',
        '| --- | --- | --- | --- | --- | --- |',
        '| review-correctness | logic-bug | 1 | 0 | 1 | 0 |',
        '| review-correctness | unknown | 1 | 0 | 0 | 1 |',
      ].join('\n')
    )
  })
})
