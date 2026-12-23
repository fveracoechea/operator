import type {Scripts} from '../fixtures/code-review-round.ts'
import type {RunInput} from '../modules/agent-host/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {TestWrite} from '../modules/github/main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import {
  NO_REPORT,
  roundLayer,
  runSelected,
} from '../fixtures/code-review-round.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {CodeReview} from './code-review.ts'

const OPTED_IN =
  '{"gate": {"commands": ["true"]}, "reviewers": ["comment-sicko"]}'

const A = [
  'export const a = 1',
  '// adds one',
  'export const total = a + 1 // the total',
  '/** Sums nothing yet. */',
  'export function sum() {}',
  '',
].join('\n')

/** A clone whose base sets `settings`, and whose working tree rewrites `a.ts`. */
const changed = Effect.fn('CodeReviewCommentSickoTest.changed')(function* (
  settings: string
) {
  const cwd = yield* GitTest.clone([
    'mkdir -p .github',
    `printf '%s' '${settings}' > .github/agent-review.json`,
    "printf 'export const a = 1\\n' > a.ts",
    'git add -A',
    'git commit -q -m init',
  ])
  yield* GitTest.shell({cwd, script: 'git switch -q -c feature'})
  yield* Files.writeText({path: `${cwd}/a.ts`, text: A})
  return cwd
})

const RENAME = {
  path: 'a.ts',
  symbol: 'sum',
  comment: '/** Sums nothing yet. */',
  kind: 'rename',
  reason: 'Name what it sums.',
}

const JUDGED = {
  deletions: [
    {path: 'a.ts', text: '// adds one'},
    {path: 'a.ts', text: '// the total'},
    {path: 'a.ts', text: '// not in the file'},
  ],
  keeps: [],
  flags: [RENAME],
}

interface ReviewInput {
  readonly settings: string
  readonly scripts: Scripts
  readonly calls: RunInput<ReportSchema>[]
}

/** Reviews a fresh working tree with the host answering as `scripts` says. */
async function reviewWith(input: ReviewInput) {
  const {settings, scripts, calls} = input
  const writes: TestWrite[] = []
  return EffectTest.runLive({
    layer: roundLayer({calls, writes, scripts}),
    effect: Effect.gen(function* () {
      const cwd = yield* changed(settings)
      const run = yield* runSelected({
        definition: CodeReview,
        input: {target: {_tag: 'WorkingTree'}},
        cwd,
      })
      if (run.result._tag !== 'AwaitingApproval')
        return yield* Effect.die(new Error('the run stopped'))
      const review = yield* Files.readText(run.result.review)
      return {draft: run.result.draft, review: Option.getOrThrow(review)}
    }),
  })
}

describe('CodeReview, Comment Sicko as a Reviewer', () => {
  test('with `reviewers` unset, Comment Sicko does not run', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const {draft} = await reviewWith({
      settings: '{"gate": {"commands": ["true"]}}',
      scripts: {'comment-sicko': JUDGED},
      calls,
    })
    expect(calls.map(({agent}) => agent)).not.toContain('comment-sicko')
    expect(draft.body).toContain('from 5 of 5 Reviewers')
  })

  test('a local run with it on posts each verified deletion as a suggestion that removes its lines, and each Reshape Flag on its symbol', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const {draft, review} = await reviewWith({
      settings: OPTED_IN,
      scripts: {'comment-sicko': JUDGED},
      calls,
    })
    const sicko = calls.find(({agent}) => agent === 'comment-sicko')
    expect(sicko?.prompt).toContain('- a.ts: lines 2-5')
    expect(sicko?.timeout).toBe('15 minutes')
    expect(
      draft.comments.map(({path, line, title, reviewer, tier}) => ({
        path,
        line,
        title,
        reviewer,
        tier,
      }))
    ).toEqual([
      {
        path: 'a.ts',
        line: 2,
        title: 'Delete this comment',
        reviewer: 'comment-sicko',
        tier: 'nice-to-have',
      },
      {
        path: 'a.ts',
        line: 3,
        title: 'Delete this comment',
        reviewer: 'comment-sicko',
        tier: 'nice-to-have',
      },
      {
        path: 'a.ts',
        line: 5,
        title: 'Reshape sum with a rename',
        reviewer: 'comment-sicko',
        tier: 'nice-to-have',
      },
    ])
    const [whole, trailing, flag] = draft.comments
    expect(whole?.body).toContain('\n```suggestion\n```\n')
    expect(trailing?.body).toContain(
      '\n```suggestion\nexport const total = a + 1\n```\n'
    )
    expect(flag?.body).toContain('Name what it sums.')
    expect(flag?.body).not.toContain('```suggestion')
    expect(review).toContain('```suggestion\nexport const total = a + 1\n```')
  })

  test('drops a deletion Apply cannot place, and counts it in the notes', async () => {
    const calls: RunInput<ReportSchema>[] = []
    const {draft} = await reviewWith({
      settings: OPTED_IN,
      scripts: {'comment-sicko': JUDGED},
      calls,
    })
    expect(draft.comments).toHaveLength(3)
    expect(draft.notes).toContain(
      '- Comment Sicko: 1 deletion it could not apply as comments only'
    )
  })

  test('its findings are all nice to have, so a draft with them approves', async () => {
    const found = await reviewWith({
      settings: OPTED_IN,
      scripts: {'comment-sicko': JUDGED},
      calls: [],
    })
    expect(found.draft.comments.map(({tier}) => tier)).toEqual([
      'nice-to-have',
      'nice-to-have',
      'nice-to-have',
    ])
    expect(found.draft.event).toBe('APPROVE')
    expect(found.draft.body).toContain('from 6 of 6 Reviewers')
  })

  test('its failure leaves the verdict alone', async () => {
    const failed = await reviewWith({
      settings: OPTED_IN,
      scripts: {'comment-sicko': NO_REPORT},
      calls: [],
    })
    expect(failed.draft.event).toBe('APPROVE')
    expect(failed.draft.notes).toContain('- Comment Sicko: timeout')
  })
})
