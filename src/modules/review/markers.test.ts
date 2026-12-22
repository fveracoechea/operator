import {describe, expect, test} from 'bun:test'
import {Effect, Option} from 'effect'

import fixture from '../../../tooling/contract/fixtures/review-markers.json' with {type: 'json'}
import {EffectTest} from '../../lib/effect-test.ts'
import {Sha} from '../git/main.ts'
import {FindingId, Review} from './main.ts'

const HEAD = Sha.make('c0ffee5e9d2c4e1fa7b3605d8e14c2b9f0a61d37')

const [roundOne, roundTwo] = fixture.reviewed.reviews.map(r => r.body)
const [refusal] = fixture.refused.reviews.map(r => r.body)
const findingComments = fixture.reviewed.threads.map(
  t => t.comments[0]?.body ?? ''
)
const authorReplies = fixture.reviewed.threads.flatMap(t =>
  t.comments.slice(1).filter(c => c.author === fixture.author)
)
const posterReplies = fixture.reviewed.threads.flatMap(t =>
  t.comments.slice(1).filter(c => c.author === fixture.bot)
)

const ENVELOPE = new RegExp(String.raw`<!-- agent-review:[^\n]*-->\s*$`, 'u')

/** The envelope at the end of a body, as the poster wrote it. */
function envelope(body: string | undefined) {
  return ENVELOPE.exec(body ?? '')?.[0].trimEnd() ?? ''
}

describe('round markers', () => {
  test("decode from each Round's review body, without the bundles", () => {
    expect(Review.readRoundMarker(roundOne ?? '')).toEqual(
      Option.some({
        round: 1,
        commit: HEAD,
        reviewers: {
          'review-correctness': 'findings',
          'review-frontend-quality': 'passed',
          'review-architecture': 'findings',
          'review-performance': 'findings',
          'review-accessibility': 'passed',
        },
        openBlockers: 2,
        run: 7001,
      })
    )
    expect(Review.readRoundMarker(roundTwo ?? '')).toEqual(
      Option.some({
        round: 2,
        commit: HEAD,
        reviewers: {
          'review-correctness': 'passed',
          'review-architecture': 'passed',
          'review-performance': 'findings',
        },
        openBlockers: 0,
        run: 7003,
      })
    )
  })

  test('encode a decoded marker as the same envelope, less the bundles', async () => {
    const marker = Option.getOrThrow(Review.readRoundMarker(roundTwo ?? ''))

    expect(await EffectTest.run({effect: Review.roundMarker(marker)})).toBe(
      `<!-- agent-review:round {"round":2,"commit":"${HEAD}","reviewers":{"review-correctness":"passed","review-architecture":"passed","review-performance":"findings"},"openBlockers":0,"run":7003} -->`
    )
  })

  test('drop a mutation status they do not know, as today', () => {
    const body = `<!-- agent-review:round {"round":3,"commit":"${HEAD}","reviewers":{},"openBlockers":0,"mutation":"exploded"} -->`

    expect(Review.readRoundMarker(body)).toEqual(
      Option.some({round: 3, commit: HEAD, reviewers: {}, openBlockers: 0})
    )
  })

  test('keep a mutation status they know', () => {
    const body = `<!-- agent-review:round {"round":3,"commit":"${HEAD}","reviewers":{},"openBlockers":1,"mutation":"survivors"} -->`

    expect(
      Option.map(Review.readRoundMarker(body), marker => marker.mutation)
    ).toEqual(Option.some('survivors'))
  })

  test('fail on a commit that is not a full SHA', () => {
    const body = `<!-- agent-review:round {"round":1,"commit":"c0ffee5","reviewers":{},"openBlockers":0} -->`

    expect(Review.readRoundMarker(body)).toEqual(Option.none())
  })

  test('read only a marker at the end of the body', () => {
    const marker = envelope(roundOne) ?? ''

    expect(Review.readRoundMarker(`${marker}\n\nLater text.`)).toEqual(
      Option.none()
    )
  })
})

describe('finding markers', () => {
  test('decode from the end of each finding comment', () => {
    expect(findingComments.map(body => Review.readFindingMarker(body))).toEqual(
      [
        Option.some({
          reviewer: 'review-architecture',
          fingerprint: FindingId.make('c1f08dd36661'),
          tier: 'blocker',
          title: 'Caller assembles the view',
          category: 'misplaced-code',
          rule: {
            kind: 'opinion',
            label: 'Ship the finished use case from the module that owns it',
            url: 'https://github.com/fveracoechea/operator/blob/main/skills/tooling/engineering-opinions/architecture.md#ship-the-finished-use-case-from-the-module-that-owns-it',
          },
          escalation: 'principle',
        }),
        Option.some({
          reviewer: 'review-correctness',
          fingerprint: FindingId.make('1d3629ab03df'),
          tier: 'blocker',
          title: 'The view reads a value the change removed',
          category: 'logic-bug',
          moved: true,
        }),
        Option.some({
          reviewer: 'review-performance',
          fingerprint: FindingId.make('d0e99bfcab45'),
          tier: 'nice-to-have',
          title: 'The new line renders on every pass',
          category: 'render-work',
          rule: {
            kind: 'pattern',
            label: 'src/view.tsx:1',
            url: 'https://github.com/terzo-ai/cerebro/blob/ba5e0a1c7d4e9f2b3c6a8d0e1f4b7c9a2d5e8f03/src/view.tsx#L1',
          },
        }),
      ]
    )
  })

  test('encode each decoded marker as the same envelope', async () => {
    const encoded = await EffectTest.run({
      effect: Effect.forEach(
        findingComments,
        body =>
          Review.findingMarker(
            Option.getOrThrow(Review.readFindingMarker(body))
          ),
        {concurrency: 1}
      ),
    })

    expect(encoded).toEqual(findingComments.map(body => envelope(body)))
  })

  test('drop each optional field an older poster wrote in another form', () => {
    const body = `<!-- agent-review:finding {"reviewer":"review-correctness","fingerprint":"0123456789ab","tier":"blocker","title":"T","category":7,"rule":{"kind":"opinion"},"escalation":"loud","moved":false} -->`

    expect(Review.readFindingMarker(body)).toEqual(
      Option.some({
        reviewer: 'review-correctness',
        fingerprint: FindingId.make('0123456789ab'),
        tier: 'blocker',
        title: 'T',
      })
    )
  })

  test('fail on a fingerprint that is not 12 hex digits', () => {
    const body = `<!-- agent-review:finding {"reviewer":"review-correctness","fingerprint":"0123","tier":"blocker","title":"T"} -->`

    expect(Review.readFindingMarker(body)).toEqual(Option.none())
  })

  test('escape > so a title never closes the comment', async () => {
    const written = `<!-- agent-review:finding {"reviewer":"review-correctness","fingerprint":"0123456789ab","tier":"blocker","title":"a -\\u003e b"} -->`
    const marker = Option.getOrThrow(Review.readFindingMarker(written))

    expect(marker.title).toBe('a -> b')
    expect(await EffectTest.run({effect: Review.findingMarker(marker)})).toBe(
      written
    )
  })
})

describe('refusal markers', () => {
  test('decode from the refused review', () => {
    expect(Review.readRefusalMarker(refusal ?? '')).toEqual(
      Option.some({
        commit: Sha.make('ed17f10a2b3c4d5e6f708192a3b4c5d6e7f80912'),
        digest: 'f6211b15457479b3',
      })
    )
  })

  test('encode the head and a digest of the message, as today', async () => {
    const commit = Sha.make('ed17f10a2b3c4d5e6f708192a3b4c5d6e7f80912')
    const message =
      'This pull request, or the branch it merges into, changes its round workflow, `.github/workflows/agent-review.yml`, so the round is not posted. A person reviews it.'

    expect(
      await EffectTest.run({effect: Review.refusalMarker({commit, message})})
    ).toBe(envelope(refusal))
  })
})

describe('answers', () => {
  test('decode the answer and the text around it from each reply', () => {
    expect(authorReplies.map(c => Review.readAnswer(c.body))).toEqual([
      Option.some({
        kind: 'disputed',
        text: 'The caller owns the view on purpose, because the module has no use case for it yet.',
      }),
      Option.some({
        kind: 'fixed',
        commit: HEAD,
        text: 'Line 1 now reads the new value.',
      }),
      Option.some({
        kind: 'answered',
        text: 'It renders once, because the parent memoizes it.',
      }),
    ])
  })

  test('encode an answer as the marker a coding agent writes', () => {
    expect(
      authorReplies.map(c =>
        Review.answerMarker(Option.getOrThrow(Review.readAnswer(c.body)))
      )
    ).toEqual(authorReplies.map(c => envelope(c.body)))
  })

  test('find none in a reply without an answer', () => {
    expect(Review.readAnswer('Thanks, will do.')).toEqual(Option.none())
  })
})

describe('the reply marker', () => {
  test("ends each of the poster's replies", () => {
    expect(posterReplies.map(c => envelope(c.body))).toEqual([
      Review.REPLY_MARKER,
      Review.REPLY_MARKER,
    ])
  })
})
