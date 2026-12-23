import type {TestWrite} from './main.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {HEAD, cannedGh} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const decodeJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

describe('GitHub.issueComments', () => {
  test("reads every page of a pull request's conversation comments, with each author and whether it is a bot", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = cannedGh([
          {
            body: [
              [
                {
                  id: 1,
                  user: {login: 'ana', type: 'User'},
                  body: 'Looks good',
                },
                {id: 2, user: null, body: 'from a deleted account'},
              ],
              [
                {
                  id: 3,
                  user: {login: 'github-actions[bot]', type: 'Bot'},
                  body: null,
                },
              ],
            ],
          },
        ])
        const github = yield* GitHub
        const comments = yield* github
          .issueComments({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(fake.calls.map(({args}) => args)).toEqual([
          [
            'api',
            '--paginate',
            '--slurp',
            'repos/{owner}/{repo}/issues/7/comments?per_page=100',
          ],
        ])
        expect(comments).toEqual([
          {id: 1, author: 'ana', bot: false, body: 'Looks good'},
          {id: 2, author: 'ghost', bot: false, body: 'from a deleted account'},
          {id: 3, author: 'github-actions[bot]', bot: true, body: ''},
        ])
      }),
    }))

  test('fails with the reason gh gives', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = cannedGh([
          {exitCode: 1, stderr: 'HTTP 404: Not Found (HTTP 404)'},
        ])
        const github = yield* GitHub
        const error = yield* github
          .issueComments({cwd: '/repo', number: 7})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error.reason).toBe('not-found')
      }),
    }))
})

describe('GitHub conversation comment writes', () => {
  test('creates a comment on the pull request', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = cannedGh([{body: {id: 11}}])
        const github = yield* GitHub
        yield* github
          .createIssueComment({cwd: '/repo', number: 7, body: 'Hello'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        const [call] = fake.calls
        expect(call?.args).toEqual([
          'api',
          '--method',
          'POST',
          'repos/{owner}/{repo}/issues/7/comments',
          '--input',
          '-',
        ])
        const sent = yield* decodeJson(call?.stdin ?? '')
        expect(sent).toEqual({body: 'Hello'})
      }),
    }))

  test('edits a comment by its id', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = cannedGh([{body: {id: 9}}])
        const github = yield* GitHub
        yield* github
          .editIssueComment({cwd: '/repo', commentId: 9, body: 'Passes'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        const [call] = fake.calls
        expect(call?.args).toEqual([
          'api',
          '--method',
          'PATCH',
          'repos/{owner}/{repo}/issues/comments/9',
          '--input',
          '-',
        ])
        const sent = yield* decodeJson(call?.stdin ?? '')
        expect(sent).toEqual({body: 'Passes'})
      }),
    }))
})

describe('GitHub.layerTest conversation comments', () => {
  test('lists the comments it was given and the ones it creates, and applies an edit', async () => {
    const writes: TestWrite[] = []
    await EffectTest.run({
      layer: GitHub.layerTest({
        pulls: [
          {
            pull: {
              number: 7,
              title: 'Add an ADR',
              url: 'https://github.com/o/r/pull/7',
              author: 'ana',
              headSha: HEAD,
              baseBranch: 'main',
              viewerDidAuthor: false,
            },
            issueComments: [{id: 9, author: 'ana', bot: false, body: 'First'}],
          },
        ],
        viewer: 'github-actions[bot]',
        writes,
      }),
      effect: Effect.gen(function* () {
        const github = yield* GitHub
        yield* github.createIssueComment({cwd: '/repo', number: 7, body: 'New'})
        const [, created] = yield* github.issueComments({
          cwd: '/repo',
          number: 7,
        })
        yield* github.editIssueComment({
          cwd: '/repo',
          commentId: created?.id ?? 0,
          body: 'Edited',
        })
        const comments = yield* github.issueComments({cwd: '/repo', number: 7})
        expect(
          comments.map(({author, bot, body}) => ({author, bot, body}))
        ).toEqual([
          {author: 'ana', bot: false, body: 'First'},
          {author: 'github-actions[bot]', bot: true, body: 'Edited'},
        ])
        expect(writes.map(({_tag}) => _tag)).toEqual([
          'IssueComment',
          'EditIssueComment',
        ])
      }),
    })
  })
})
