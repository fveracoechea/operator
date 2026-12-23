import type {Answer} from '../../fixtures/github.ts'
import type {GitHubError} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {HEAD, cannedGh} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const decodeJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

interface WriteInput {
  readonly answer: Answer
  readonly write: (
    github: GitHub['Service']
  ) => Effect.Effect<void, GitHubError>
}

const written = Effect.fn('GitHubWritesTest.written')(function* (
  input: WriteInput
) {
  const fake = cannedGh([input.answer])
  const github = yield* GitHub
  yield* input.write(github).pipe(Effect.provideService(GitHub.Gh, fake.gh))
  const [call] = fake.calls
  const body =
    call?.stdin === undefined
      ? undefined
      : yield* decodeJson(call.stdin).pipe(Effect.orDie)
  return {args: call?.args ?? [], body}
})

describe('GitHub writes', () => {
  test.each([
    [
      'adds labels',
      (github: GitHub['Service']) =>
        github.addLabels({cwd: '/repo', number: 7, labels: ['needs-human']}),
      [
        'api',
        '--method',
        'POST',
        'repos/{owner}/{repo}/issues/7/labels',
        '--input',
        '-',
      ],
      {labels: ['needs-human']},
    ],
    [
      'asks a team for a review',
      (github: GitHub['Service']) =>
        github.requestTeam({cwd: '/repo', number: 7, team: 'frontend'}),
      [
        'api',
        '--method',
        'POST',
        'repos/{owner}/{repo}/pulls/7/requested_reviewers',
        '--input',
        '-',
      ],
      {team_reviewers: ['frontend']},
    ],
    [
      'replies in a thread',
      (github: GitHub['Service']) =>
        github.reply({
          cwd: '/repo',
          number: 7,
          commentId: 21,
          body: 'The dispute holds.',
        }),
      [
        'api',
        '--method',
        'POST',
        'repos/{owner}/{repo}/pulls/7/comments/21/replies',
        '--input',
        '-',
      ],
      {body: 'The dispute holds.'},
    ],
    [
      'dismisses a review',
      (github: GitHub['Service']) =>
        github.dismissReview({
          cwd: '/repo',
          number: 7,
          review: 11,
          message: 'No open blocker.',
        }),
      [
        'api',
        '--method',
        'PUT',
        'repos/{owner}/{repo}/pulls/7/reviews/11/dismissals',
        '--input',
        '-',
      ],
      {message: 'No open blocker.', event: 'DISMISS'},
    ],
    [
      'posts one inline comment alone, as a range on the new side',
      (github: GitHub['Service']) =>
        github.postComment({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          comment: {path: 'a.ts', line: 4, startLine: 2, body: 'finding'},
        }),
      [
        'api',
        '--method',
        'POST',
        'repos/{owner}/{repo}/pulls/7/comments',
        '--input',
        '-',
      ],
      {
        commit_id: HEAD,
        path: 'a.ts',
        line: 4,
        side: 'RIGHT',
        start_line: 2,
        start_side: 'RIGHT',
        body: 'finding',
      },
    ],
    [
      'posts one comment alone on a whole file, with no line',
      (github: GitHub['Service']) =>
        github.postFileComment({
          cwd: '/repo',
          number: 7,
          commit: HEAD,
          comment: {path: 'a.ts', body: 'finding'},
        }),
      [
        'api',
        '--method',
        'POST',
        'repos/{owner}/{repo}/pulls/7/comments',
        '--input',
        '-',
      ],
      {commit_id: HEAD, path: 'a.ts', subject_type: 'file', body: 'finding'},
    ],
  ])('%s', async (_, write, args, body) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const call = yield* written({answer: {body: {id: 1}}, write})
        expect(call.args).toEqual(args)
        expect(call.body).toEqual(body)
      }),
    })
  )

  test('resolves a thread by its node id through GraphQL', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const call = yield* written({
          answer: {
            body: {data: {resolveReviewThread: {thread: {isResolved: true}}}},
          },
          write: github =>
            github.resolveThread({cwd: '/repo', thread: 'PRRT_1'}),
        })
        expect(call.args.slice(0, 2)).toEqual(['api', 'graphql'])
        expect(call.args).toContain('thread=PRRT_1')
      }),
    }))

  test('removes a label by its encoded name, and a label already gone is no failure', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const call = yield* written({
          answer: {exitCode: 1, stderr: 'gh: Label does not exist (HTTP 404)'},
          write: github =>
            github.removeLabel({cwd: '/repo', number: 7, label: 'needs human'}),
        })
        expect(call.args).toEqual([
          'api',
          '--method',
          'DELETE',
          'repos/{owner}/{repo}/issues/7/labels/needs%20human',
        ])
      }),
    }))

  test('a label that cannot be removed fails with its reason', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const error = yield* written({
          answer: {
            exitCode: 1,
            stderr: 'gh: Resource not accessible (HTTP 403)',
          },
          write: github =>
            github.removeLabel({cwd: '/repo', number: 7, label: 'needs-human'}),
        }).pipe(Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'forbidden',
        })
      }),
    }))
})
