import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {cannedGh as fakeGh, HEAD} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const PULL = {
  number: 7,
  title: 'Add sum',
  html_url: 'https://github.com/o/r/pull/7',
  head: {sha: HEAD},
  base: {ref: 'main'},
  user: {login: 'ana'},
}

describe('GitHub.pullRequest', () => {
  test('asks REST for the pull request of the current repo once, never for the viewer, and decodes its facts', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([{body: PULL}])
        const github = yield* GitHub
        const pull = yield* github
          .pullRequest({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(pull).toEqual({
          number: 7,
          title: 'Add sum',
          url: 'https://github.com/o/r/pull/7',
          author: 'ana',
          headSha: HEAD,
          baseBranch: 'main',
        })
        expect(fake.calls.map(({cwd, args}) => ({cwd, args}))).toEqual([
          {cwd: '/repo', args: ['api', 'repos/{owner}/{repo}/pulls/7']},
        ])
      }),
    }))

  test('reads a deleted author as ghost', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([{body: {...PULL, user: null}}])
        const github = yield* GitHub
        const pull = yield* github
          .pullRequest({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(pull.author).toBe('ghost')
      }),
    }))

  test('fails with not-found when the number names no pull request', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([
          {
            exitCode: 1,
            body: {message: 'Not Found'},
            stderr: 'gh: Not Found (HTTP 404)\n',
          },
        ])
        const github = yield* GitHub
        const error = yield* github
          .pullRequest({cwd: '/repo', number: 99})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'not-found',
        })
        expect(error.message).toContain('Not Found')
      }),
    }))

  test('fails with invalid-response on an answer that does not decode', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([{body: {number: 7}}])
        const github = yield* GitHub
        const error = yield* github
          .pullRequest({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error.reason).toBe('invalid-response')
      }),
    }))
})

describe('GitHub.viewer', () => {
  test('asks REST for the login gh posts as', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([{body: {login: 'bo'}}])
        const github = yield* GitHub
        const login = yield* github
          .viewer({cwd: '/repo'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(login).toBe('bo')
        expect(fake.calls.map(({cwd, args}) => ({cwd, args}))).toEqual([
          {cwd: '/repo', args: ['api', 'user']},
        ])
      }),
    }))
})

describe('GitHubError reasons', () => {
  test.each([
    [{exitCode: 127, stderr: 'gh: command not found'}, 'gh-missing'],
    [
      {
        exitCode: 4,
        stderr: 'To get started with GitHub CLI, run gh auth login',
      },
      'unauthenticated',
    ],
    [
      {exitCode: 1, stderr: 'gh: Bad credentials (HTTP 401)'},
      'unauthenticated',
    ],
    [
      {exitCode: 1, stderr: 'gh: Resource not accessible (HTTP 403)'},
      'forbidden',
    ],
    [
      {exitCode: 1, stderr: 'gh: API rate limit exceeded for user (HTTP 403)'},
      'rate-limited',
    ],
    [{exitCode: 1, stderr: 'gh: Too Many Requests (HTTP 429)'}, 'rate-limited'],
    [{exitCode: 1, stderr: 'gh: Not Found (HTTP 404)'}, 'not-found'],
    [
      {exitCode: 1, stderr: 'gh: Validation Failed (HTTP 422)'},
      'unprocessable',
    ],
    [{exitCode: 1, stderr: 'gh: Server Error (HTTP 502)'}, 'failed'],
  ] as const)('%o fails as %s', async (answer, reason) =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([answer])
        const github = yield* GitHub
        const error = yield* github
          .pullRequest({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error.reason).toBe(reason)
      }),
    })
  )
})

const decodeBody = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))

describe('GitHub.postReview', () => {
  test('posts one review with its inline comments on the head commit, through gh on stdin', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([
          {
            body: {
              id: 81,
              html_url: 'https://github.com/o/r/pull/7#pullrequestreview-81',
            },
          },
        ])
        const github = yield* GitHub
        const posted = yield* github
          .postReview({
            cwd: '/repo',
            number: 7,
            review: {
              commit: HEAD,
              event: 'REQUEST_CHANGES',
              body: 'One blocker.',
              comments: [
                {path: 'a.ts', line: 2, body: 'Sum subtracts.'},
                {path: 'b.ts', line: 9, startLine: 4, body: 'Too long.'},
              ],
            },
          })
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        const [call] = fake.calls
        const sent = yield* decodeBody(call?.stdin ?? '')
        expect(posted).toEqual({
          id: 81,
          url: 'https://github.com/o/r/pull/7#pullrequestreview-81',
        })
        expect(call?.args).toEqual([
          'api',
          '--method',
          'POST',
          'repos/{owner}/{repo}/pulls/7/reviews',
          '--input',
          '-',
        ])
        expect(sent).toEqual({
          commit_id: HEAD,
          event: 'REQUEST_CHANGES',
          body: 'One blocker.',
          comments: [
            {path: 'a.ts', line: 2, side: 'RIGHT', body: 'Sum subtracts.'},
            {
              path: 'b.ts',
              line: 9,
              side: 'RIGHT',
              start_line: 4,
              start_side: 'RIGHT',
              body: 'Too long.',
            },
          ],
        })
      }),
    }))

  test('fails with unprocessable when GitHub rejects the review', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = fakeGh([
          {
            exitCode: 1,
            stderr:
              'gh: Unprocessable Entity (HTTP 422)\nCan not approve your own pull request',
          },
        ])
        const github = yield* GitHub
        const error = yield* github
          .postReview({
            cwd: '/repo',
            number: 7,
            review: {
              commit: HEAD,
              event: 'APPROVE',
              body: 'Fine.',
              comments: [],
            },
          })
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error.reason).toBe('unprocessable')
        expect(error.message).toContain('Can not approve your own pull request')
      }),
    }))
})
