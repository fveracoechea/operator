import type {Comment} from '../../fixtures/adr-review.ts'
import type {Outcome as OutcomeType} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {BOT, MARKER, conversationGh} from '../../fixtures/adr-review.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {Sha} from '../git/main.ts'
import {GitHub} from '../github/main.ts'
import {Adr, Outcome} from './main.ts'

const HEAD = Sha.make('0123456789abcdef0123456789abcdef01234567')

const FAIL = Outcome.cases.Fail.make({
  adrs: [
    {
      path: 'docs/adr/0003-three.md',
      findings: [
        {
          severity: 'blocking',
          check: 'house-shape',
          quote: 'we will probably cache sessions',
          requires: 'The decision stated as a fact.',
        },
      ],
    },
  ],
})

const FAIL_BODY = [
  '## ADR review',
  '',
  '### docs/adr/0003-three.md',
  '',
  '- **Blocking** (house shape): "we will probably cache sessions". The decision stated as a fact.',
  '',
  '_Reviewed `0123456`._',
  '',
  MARKER,
].join('\n')

const EARLIER: Comment = {
  id: 9,
  user: BOT,
  body: `## ADR review\n\nan earlier failure\n\n${MARKER}`,
}

interface PublishInput {
  readonly outcome: OutcomeType
  readonly comments?: readonly Comment[]
  readonly runUrl?: string
  readonly pullHead?: string
  readonly bot?: string
}

const published = Effect.fn('AdrPublishTest.published')(function* (
  input: PublishInput
) {
  const {outcome, comments = [], runUrl, pullHead, bot} = input
  const fake = conversationGh(comments, pullHead)
  const adr = yield* Adr
  const pull = {cwd: '/repo', number: 42}
  const result = yield* adr
    .live({...pull, ...(bot === undefined ? {} : {bot})})
    .pipe(
      Effect.flatMap(live =>
        adr.publish({
          ...pull,
          head: HEAD,
          outcome,
          live,
          ...(runUrl === undefined ? {} : {runUrl}),
        })
      ),
      Effect.provideService(GitHub.Gh, fake.gh)
    )
  return {result, writes: fake.writes}
})

async function run(input: PublishInput) {
  return EffectTest.run({layer: Adr.layer, effect: published(input)})
}

describe('Adr.publish', () => {
  test('a failure creates the summary comment, with the marker after the report', async () => {
    expect(await run({outcome: FAIL})).toEqual({
      result: 'created',
      writes: [
        {
          method: 'POST',
          path: 'repos/{owner}/{repo}/issues/42/comments',
          body: FAIL_BODY,
        },
      ],
    })
  })

  test('a failure after a failure edits the same comment', async () => {
    expect(await run({outcome: FAIL, comments: [EARLIER]})).toEqual({
      result: 'updated',
      writes: [
        {
          method: 'PATCH',
          path: 'repos/{owner}/{repo}/issues/comments/9',
          body: FAIL_BODY,
        },
      ],
    })
  })

  test('the same body again leaves the comment alone', async () => {
    const same = {id: 9, user: BOT, body: `${FAIL_BODY}\n`}
    expect(await run({outcome: FAIL, comments: [same]})).toEqual({
      result: 'unchanged',
      writes: [],
    })
  })

  test('a review that did not complete creates the comment, with the reason and the run', async () => {
    const {writes} = await run({
      outcome: Outcome.cases.NotRun.make({reason: 'adr-critic gave no report'}),
      runUrl: 'https://github.com/o/r/actions/runs/1',
    })
    expect(writes.map(({body}) => body)).toEqual([
      [
        '## ADR review',
        '',
        ':warning: **This review did not complete for `0123456`.**',
        '',
        'Reason: adr-critic gave no report',
        '',
        'See [the workflow run](https://github.com/o/r/actions/runs/1).',
        '',
        MARKER,
      ].join('\n'),
    ])
  })

  test('a pass on a pull request with no earlier comment posts nothing', async () => {
    expect(await run({outcome: Outcome.cases.Pass.make({adrs: []})})).toEqual({
      result: 'none',
      writes: [],
    })
  })

  test('a pass and a run with no ADR change edit an earlier failure to one line', async () => {
    const pass = await run({
      outcome: Outcome.cases.Pass.make({adrs: []}),
      comments: [EARLIER],
    })
    const none = await run({
      outcome: Outcome.cases.NoChanges.make({}),
      comments: [EARLIER],
    })
    expect([...pass.writes, ...none.writes]).toEqual([
      {
        method: 'PATCH',
        path: 'repos/{owner}/{repo}/issues/comments/9',
        body: `## ADR review\n\nPasses as of \`0123456\`.\n\n${MARKER}`,
      },
      {
        method: 'PATCH',
        path: 'repos/{owner}/{repo}/issues/comments/9',
        body: `## ADR review\n\nNo ADR changes to review as of \`0123456\`.\n\n${MARKER}`,
      },
    ])
  })

  test('a skip posts nothing, even over an earlier failure', async () => {
    expect(
      await run({
        outcome: Outcome.cases.Skipped.make({reason: 'A fork.'}),
        comments: [EARLIER],
      })
    ).toEqual({result: 'none', writes: []})
  })

  test("finds its comment only by the marker and the workflow bot's author", async () => {
    const quoted = {
      id: 3,
      user: {login: 'ana', type: 'User'},
      body: `It said:\n\n${MARKER}`,
    }
    const otherBot = {
      id: 4,
      user: {login: 'operator-review[bot]', type: 'Bot'},
      body: `Review\n\n${MARKER}`,
    }
    const {writes} = await run({outcome: FAIL, comments: [quoted, otherBot]})
    expect(writes.map(({method}) => method)).toEqual(['POST'])
  })

  test('a run on a commit the pull request moved past leaves the comment to the newer run', async () => {
    expect(
      await run({
        outcome: FAIL,
        comments: [EARLIER],
        pullHead: 'f'.repeat(40),
      })
    ).toEqual({result: 'none', writes: []})
  })

  test('finds the comment of the login the caller names, such as an App', async () => {
    const app = {login: 'my-app[bot]', type: 'Bot'}
    const {writes} = await run({
      outcome: FAIL,
      comments: [{...EARLIER, user: app}],
      bot: app.login,
    })
    expect(writes.map(({method, path}) => `${method} ${path}`)).toEqual([
      'PATCH repos/{owner}/{repo}/issues/comments/9',
    ])
  })

  test('cuts a report too long for one GitHub comment, and says so before the marker', async () => {
    const [finding] = FAIL.adrs[0]?.findings ?? []
    const long = Outcome.cases.Fail.make({
      adrs: [
        {
          path: 'docs/adr/0003-three.md',
          findings:
            finding === undefined
              ? []
              : [{...finding, requires: 'x'.repeat(100_000)}],
        },
      ],
    })
    const {writes} = await run({outcome: long})
    const body = writes[0]?.body ?? ''
    expect(body.length).toBeLessThan(65_536)
    expect(body.length).toBeGreaterThan(60_000)
    expect(body).toEndWith(
      `x\n\n_The report is cut here to fit one comment. \`adr-review.md\` in the run folder holds all of it._\n\n${MARKER}`
    )
  })
})
