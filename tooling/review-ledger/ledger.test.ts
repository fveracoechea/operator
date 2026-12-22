import {describe, expect, test} from 'bun:test'

import {
  ADR,
  BOT,
  OPINION,
  answer,
  defect,
  finding,
  pull,
  round,
  thread,
} from './fixture.ts'
import {
  THRESHOLDS,
  ledgerOf,
  proposalText,
  proposalsOf,
  proposalsSummary,
  roundsOf,
  roundsText,
  summaryOf,
} from './ledger.ts'
import {linkedOnly} from './rules.ts'

describe('rebuild the outcome of each finding', () => {
  test('a thread the poster resolved after a fixed answer counts as fixed for its rule', () => {
    const [record] = ledgerOf([pull(1, [thread(1)])], BOT, linkedOnly)
    expect(record).toMatchObject({
      key: 'fveracoechea/operator/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case',
      label: 'Ship the finished use case',
      url: OPINION,
      operator: true,
      fixed: [
        {
          pull: 'https://github.com/terzo-ai/cerebro/pull/1',
          thread: thread(1).url,
        },
      ],
      disputed: [],
      forAuthor: 0,
    })
  })

  test('a disputed answer counts as a dispute, whatever the thread state', () => {
    const [record] = ledgerOf(
      [
        pull(1, [
          thread(1, {
            resolved: false,
            comments: [finding(), answer('disputed')],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.fixed).toEqual([])
    expect(record?.disputed).toHaveLength(1)
  })

  test('an escalation decided for the author counts against the cited rule', () => {
    const escalated = [
      finding(OPINION, {escalation: 'principle'}),
      answer('answered'),
    ]
    const resolvedByAnotherPerson = pull(1, [
      thread(1, {resolvedBy: 'tech-lead', comments: escalated}),
    ])
    const mergedWithItOpen = pull(2, [
      thread(2, {resolved: false, resolvedBy: undefined, comments: escalated}),
    ])
    const resolvedByItsAuthor = pull(3, [
      thread(3, {resolvedBy: 'author', comments: escalated}),
    ])
    const records = ledgerOf(
      [resolvedByAnotherPerson, mergedWithItOpen, resolvedByItsAuthor],
      BOT,
      linkedOnly
    )
    expect(records[0]?.forAuthor).toBe(2)
    expect(records[0]?.disputed.map(d => d.pull)).toEqual([
      'https://github.com/terzo-ai/cerebro/pull/1',
      'https://github.com/terzo-ai/cerebro/pull/2',
    ])
  })

  test('an escalation that the poster resolved after a fix counts for the rule', () => {
    const [record] = ledgerOf(
      [
        pull(1, [
          thread(1, {
            comments: [
              finding(OPINION, {escalation: 'principle'}),
              answer('fixed'),
            ],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.fixed).toHaveLength(1)
    expect(record?.forAuthor).toBe(0)
  })

  test('a dispute that a later fix replaced counts only as fixed', () => {
    const [record] = ledgerOf(
      [
        pull(1, [
          thread(1, {
            comments: [finding(), answer('disputed'), answer('fixed')],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.fixed).toHaveLength(1)
    expect(record?.disputed).toEqual([])
  })

  test('an escalation that a teammate resolved with no answer is not decided for the author', () => {
    const [record] = ledgerOf(
      [
        pull(1, [
          thread(1, {
            resolvedBy: 'teammate',
            comments: [finding(OPINION, {escalation: 'principle'})],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.forAuthor).toBe(0)
    expect(record?.disputed).toEqual([])
  })

  test('a bot that authored the pull request and resolved the thread did not decide it', () => {
    const [record] = ledgerOf(
      [
        pull(
          1,
          [
            thread(1, {
              resolvedBy: 'dependabot',
              comments: [
                finding(OPINION, {escalation: 'principle'}),
                answer('answered', 'dependabot[bot]'),
              ],
            }),
          ],
          {author: 'dependabot[bot]'}
        ),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.forAuthor).toBe(0)
  })

  test('a project rule keys on its path, not on the base commit in its link', () => {
    const records = ledgerOf(
      [
        pull(1, [
          thread(1, {
            comments: [
              finding(ADR('a'.repeat(40)), {label: 'docs/adr/0004-errors.md'}),
              answer('fixed'),
            ],
          }),
        ]),
        pull(2, [
          thread(2, {
            comments: [
              finding(ADR('b'.repeat(40)), {label: 'docs/adr/0004-errors.md'}),
              answer('fixed'),
            ],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      key: 'terzo-ai/cerebro/docs/adr/0004-errors.md',
      operator: false,
    })
    expect(records[0]?.fixed).toHaveLength(2)
  })

  test('a thread that another account opened, or that cites no checked rule, is not counted', () => {
    const noRule = defect()
    expect(
      ledgerOf(
        [
          pull(1, [
            thread(1, {
              comments: [{...finding(), author: 'someone'}, answer('fixed')],
            }),
            thread(2, {comments: [noRule, answer('fixed')]}),
          ]),
        ],
        BOT,
        linkedOnly
      )
    ).toEqual([])
  })

  test('a thread still open with no answer counts as nothing yet', () => {
    const [record] = ledgerOf(
      [
        pull(
          1,
          [
            thread(1, {
              resolved: false,
              resolvedBy: undefined,
              comments: [finding()],
            }),
          ],
          {merged: false}
        ),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.fixed).toEqual([])
    expect(record?.disputed).toEqual([])
  })
})

describe('count a fix with no later round', () => {
  test('a fixed answer counts as fixed, also when no later round resolved the thread', () => {
    const [record] = ledgerOf(
      [
        pull(1, [
          thread(1, {
            resolved: false,
            resolvedBy: undefined,
            comments: [finding(), answer('fixed')],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(record?.fixed).toHaveLength(1)
    expect(record?.disputed).toEqual([])
  })
})

describe('propose a change for a rule over its threshold', () => {
  function fixedIn(pulls: number, perPull: number) {
    return Array.from({length: pulls}, (_, p) =>
      pull(
        p + 1,
        Array.from({length: perPull}, (__, t) => thread((p + 1) * 10 + t))
      )
    )
  }

  test('an operator rule fixed again and again gets a lint proposal', () => {
    const {lint} = THRESHOLDS
    const proposals = proposalsOf(
      ledgerOf(
        fixedIn(lint.pulls, Math.ceil(lint.count / lint.pulls)),
        BOT,
        linkedOnly
      )
    )
    expect(proposals).toHaveLength(1)
    expect(proposals[0]).toMatchObject({
      kind: 'lint',
      slug: 'lint-skills-tooling-engineering-opinions-architecture-ship-the-finished-use-case',
    })
  })

  test('a rule under its count, or in too few pull requests, opens no proposal', () => {
    const {lint} = THRESHOLDS
    const manyFixesInOnePullTooFew = fixedIn(lint.pulls - 1, lint.count)
    expect(
      proposalsOf(ledgerOf(manyFixesInOnePullTooFew, BOT, linkedOnly))
    ).toEqual([])
    const enoughPullsWithOneFixTooFew = fixedIn(lint.count - 1, 1)
    expect(lint.count - 1).toBeGreaterThanOrEqual(lint.pulls)
    expect(
      proposalsOf(ledgerOf(enoughPullsWithOneFixTooFew, BOT, linkedOnly))
    ).toEqual([])
  })

  test('an operator rule disputed again and again gets a rewrite proposal', () => {
    const {rewrite} = THRESHOLDS
    const pulls = Array.from({length: rewrite.count}, (_, i) =>
      pull(i + 1, [
        thread(i + 1, {
          resolved: false,
          comments: [finding(), answer('disputed')],
        }),
      ])
    )
    const [proposal] = proposalsOf(ledgerOf(pulls, BOT, linkedOnly))
    expect(proposal?.kind).toBe('rewrite')
    expect(proposal?.record.disputed).toHaveLength(rewrite.count)
  })

  test('a project rule over its threshold gets no operator proposal', () => {
    const {lint} = THRESHOLDS
    const pulls = Array.from({length: lint.count}, (_, i) =>
      pull(i + 1, [
        thread(i + 1, {
          comments: [
            finding(ADR('a'.repeat(40)), {label: 'docs/adr/0004-errors.md'}),
            answer('fixed'),
          ],
        }),
      ])
    )
    expect(proposalsOf(ledgerOf(pulls, BOT, linkedOnly))).toEqual([])
  })
})

describe('write a proposal', () => {
  test('a proposal shows the counts and links the example threads', () => {
    const pulls = [1, 2, 3].map(n =>
      pull(n, [
        thread(n, {resolved: false, comments: [finding(), answer('disputed')]}),
      ])
    )
    const [proposal] = proposalsOf(ledgerOf(pulls, BOT, linkedOnly))
    expect(proposal && proposalText(proposal, '2026-11-02')).toBe(
      [
        '# A rewrite for "Ship the finished use case"',
        '',
        `The weekly review ledger proposes this on 2026-11-02, from the agent review rounds of the last ${THRESHOLDS.windowDays} days.`,
        `The rule is [Ship the finished use case](${OPINION}).`,
        '',
        'People dispute findings under this rule again and again, or a person decided its escalation for the author.',
        'Read the example threads. Then narrow the rule, add the disputed case to its `Not a finding:` line, lower its strength, or remove it.',
        '',
        '| Outcome | Findings | Pull requests |',
        '| --- | --- | --- |',
        '| Fixed by the author | 0 | 0 |',
        '| Disputed, or escalated and decided for the author | 3 | 3 |',
        '| Escalations decided for the author | 0 | |',
        '',
        'Example threads, 3 of 3:',
        '',
        '- https://github.com/terzo-ai/cerebro/pull/1#discussion_r1',
        '- https://github.com/terzo-ai/cerebro/pull/2#discussion_r2',
        '- https://github.com/terzo-ai/cerebro/pull/3#discussion_r3',
        '',
      ].join('\n')
    )
  })
})

describe('summarise the run', () => {
  test('with no rule over a threshold, the summary says the job opens no proposal', () => {
    const records = ledgerOf([pull(1, [thread(1)])], BOT, linkedOnly)
    expect(proposalsOf(records)).toEqual([])
    expect(proposalsSummary(proposalsOf(records), true)).toContain(
      'No operator rule passed its threshold, so the job opens no proposal.'
    )
    expect(summaryOf(records)).toContain(
      `| [Ship the finished use case](${OPINION}) | 1 | 0 | 0 |`
    )
  })

  test('a project rule over a threshold is named for a change in its own repository', () => {
    const {lint} = THRESHOLDS
    const records = ledgerOf(
      Array.from({length: lint.count}, (_, i) =>
        pull(i + 1, [
          thread(i + 1, {
            comments: [
              finding(ADR('a'.repeat(40)), {label: 'docs/adr/0004-errors.md'}),
              answer('fixed'),
            ],
          }),
        ])
      ),
      BOT,
      linkedOnly
    )
    expect(summaryOf(records)).toContain(
      `- lint: [docs/adr/0004-errors.md](${ADR('a'.repeat(40))})`
    )
  })
})

describe('report how the rounds work', () => {
  const pulls = [
    pull(1, [], {
      reviews: [
        round(1, '2026-10-20T10:00:00Z'),
        {
          author: 'a-teammate',
          state: 'COMMENTED',
          submittedAt: '2026-10-20T11:00:00Z',
          body: 'Looks fine.',
        },
        round(2, '2026-10-20T13:00:00Z', 'APPROVED'),
      ],
    }),
    pull(2, [], {
      reviews: [1, 2, 3, 4].map(n => round(n, `2026-10-2${n}T09:00:00Z`)),
      labeled: ['needs-human'],
    }),
    pull(3, [], {reviews: [round(1, '2026-10-22T08:00:00Z', 'APPROVED')]}),
    pull(4, [], {
      reviews: [round(1, '2026-10-22T08:00:00Z', 'APPROVED', 'a-teammate')],
    }),
  ]

  test('the rounds, approvals, escalations to a person and time to approval of each pull request', () => {
    expect(roundsOf(pulls, BOT, [])).toEqual({
      pulls: 3,
      rounds: {median: 2, p90: 4},
      approved: 2,
      needsHuman: 1,
      forAuthor: 0,
      disputes: 0,
      hoursToApproval: {median: 0, p90: 3},
    })
  })

  test('the escalations decided for the author and the disputes come from the rule records', () => {
    const records = ledgerOf(
      [
        pull(1, [
          thread(1, {
            resolved: false,
            comments: [finding(), answer('disputed')],
          }),
        ]),
      ],
      BOT,
      linkedOnly
    )
    expect(roundsOf([], BOT, records)).toMatchObject({
      disputes: 1,
      forAuthor: 0,
    })
  })

  test('the summary shows each number, and says so when no pull request had a round', () => {
    const text = roundsText(roundsOf(pulls, BOT, []))
    expect(text).toContain('| Rounds per pull request, median and p90 | 2, 4 |')
    expect(text).toContain('| Approved by the poster | 2 |')
    expect(text).toContain('| Reached `needs-human` | 1 |')
    expect(text).toContain(
      '| First round to approval, median and p90 | 0 h, 3 h |'
    )
    expect(
      roundsText(
        roundsOf(
          [pull(5, [], {reviews: [round(1, '2026-10-22T08:00:00Z')]})],
          BOT,
          []
        )
      )
    ).toContain('| First round to approval, median and p90 | no approval |')
    expect(roundsText(roundsOf([], BOT, []))).toContain(
      'No pull request had an agent review round in this window.'
    )
  })
})
