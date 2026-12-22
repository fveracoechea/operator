import {describe, expect, test} from 'bun:test'
import {Effect} from 'effect'

import {cannedGh} from '../../fixtures/github.ts'
import {EffectTest} from '../../lib/effect-test.ts'
import {GitHub} from './main.ts'

const {layer} = GitHub

const BOT = {__typename: 'Bot', login: 'operator-review'}
const ANA = {__typename: 'User', login: 'ana'}

function page(hasNextPage = false) {
  return {hasNextPage}
}

const ANSWER = {
  data: {
    repository: {
      pullRequest: {
        labels: {pageInfo: page(), nodes: [{name: 'needs-human'}]},
        reviews: {
          pageInfo: {hasPreviousPage: false},
          nodes: [
            {databaseId: 11, state: 'COMMENTED', body: 'round', author: BOT},
            {databaseId: 12, state: 'APPROVED', body: '', author: null},
          ],
        },
        reviewThreads: {
          pageInfo: page(),
          nodes: [
            {
              id: 'PRRT_1',
              isResolved: true,
              resolvedBy: {login: 'operator-review'},
              path: 'a.ts',
              line: 4,
              startLine: 2,
              originalLine: 9,
              originalStartLine: 8,
              comments: {
                pageInfo: page(),
                nodes: [
                  {
                    databaseId: 21,
                    body: 'finding',
                    url: 'https://github.com/o/r/pull/7#discussion_r21',
                    author: BOT,
                  },
                  {
                    databaseId: 22,
                    body: 'answer',
                    url: 'https://github.com/o/r/pull/7#discussion_r22',
                    author: ANA,
                  },
                ],
              },
            },
            {
              id: 'PRRT_2',
              isResolved: false,
              resolvedBy: null,
              path: 'b.ts',
              line: null,
              startLine: null,
              originalLine: 6,
              originalStartLine: null,
              comments: {pageInfo: page(), nodes: []},
            },
          ],
        },
        timelineItems: {
          nodes: [
            {actor: ANA, label: {name: 'bug'}},
            {actor: BOT, label: {name: 'needs-human'}},
            {},
          ],
        },
      },
    },
  },
}

describe('GitHub.conversation', () => {
  test('reads the reviews, threads, labels and labellers in one query, with REST logins', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const fake = cannedGh([{body: ANSWER}])
        const github = yield* GitHub
        const conversation = yield* github
          .conversation({cwd: '/repo', number: 7, bot: 'operator-review[bot]'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(conversation).toEqual({
          reviews: [
            {
              id: 11,
              state: 'COMMENTED',
              author: 'operator-review[bot]',
              body: 'round',
            },
            {id: 12, state: 'APPROVED', author: 'ghost', body: ''},
          ],
          threads: [
            {
              id: 'PRRT_1',
              resolved: true,
              resolvedBy: 'operator-review',
              path: 'a.ts',
              line: 2,
              comments: [
                {
                  id: 21,
                  author: 'operator-review[bot]',
                  body: 'finding',
                  url: 'https://github.com/o/r/pull/7#discussion_r21',
                },
                {
                  id: 22,
                  author: 'ana',
                  body: 'answer',
                  url: 'https://github.com/o/r/pull/7#discussion_r22',
                },
              ],
            },
            {
              id: 'PRRT_2',
              resolved: false,
              path: 'b.ts',
              line: 6,
              comments: [],
            },
          ],
          labels: ['needs-human'],
          labelEvents: [
            {label: 'bug', actor: 'ana'},
            {label: 'needs-human', actor: 'operator-review[bot]'},
          ],
        })
        expect(fake.calls[0]?.args).toContain('number=7')
        expect(fake.calls[0]?.args).toContain('bot=operator-review[bot]')
        expect(fake.calls[0]?.args.join(' ')).toContain(
          'reviews(last: 100, author: $bot)'
        )
      }),
    }))

  test('reads a thread on a whole file, which names no line, at line 0', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const whole = structuredClone(ANSWER)
        Object.assign(
          whole.data.repository.pullRequest.reviewThreads.nodes[1] ?? {},
          {
            originalLine: null,
          }
        )
        const fake = cannedGh([{body: whole}])
        const github = yield* GitHub
        const conversation = yield* github
          .conversation({cwd: '/repo', number: 7, bot: 'operator-review[bot]'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(conversation.threads[1]).toMatchObject({path: 'b.ts', line: 0})
      }),
    }))

  test('reads the labels, the threads and the comments of a thread past their first page', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const long = structuredClone(ANSWER)
        const pull = long.data.repository.pullRequest
        Object.assign(pull.labels.pageInfo, {
          hasNextPage: true,
          endCursor: 'L1',
        })
        Object.assign(pull.reviewThreads.pageInfo, {
          hasNextPage: true,
          endCursor: 'T1',
        })
        Object.assign(pull.reviewThreads.nodes[0]?.comments.pageInfo ?? {}, {
          hasNextPage: true,
          endCursor: 'C1',
        })
        const third = {
          ...pull.reviewThreads.nodes[1],
          id: 'PRRT_3',
          comments: {pageInfo: page(), nodes: []},
        }
        const reply = {
          databaseId: 23,
          body: 'later',
          url: 'https://github.com/o/r/pull/7#discussion_r23',
          author: ANA,
        }
        const fake = cannedGh([
          {body: long},
          {
            body: {
              data: {
                repository: {
                  pullRequest: {
                    labels: {pageInfo: page(), nodes: [{name: 'bug'}]},
                  },
                },
              },
            },
          },
          {
            body: {
              data: {
                repository: {
                  pullRequest: {
                    reviewThreads: {pageInfo: page(), nodes: [third]},
                  },
                },
              },
            },
          },
          {
            body: {
              data: {node: {comments: {pageInfo: page(), nodes: [reply]}}},
            },
          },
        ])
        const github = yield* GitHub
        const conversation = yield* github
          .conversation({cwd: '/repo', number: 7, bot: 'operator-review[bot]'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh))
        expect(conversation.labels).toEqual(['needs-human', 'bug'])
        expect(conversation.threads.map(({id}) => id)).toEqual([
          'PRRT_1',
          'PRRT_2',
          'PRRT_3',
        ])
        expect(conversation.threads[0]?.comments.map(({id}) => id)).toEqual([
          21, 22, 23,
        ])
        expect(
          fake.calls.map(({args}) => args.filter((_, at) => at > 3))
        ).toEqual([
          [
            '-F',
            'owner={owner}',
            '-F',
            'repo={repo}',
            '-F',
            'number=7',
            '-F',
            'bot=operator-review[bot]',
          ],
          [
            '-F',
            'owner={owner}',
            '-F',
            'repo={repo}',
            '-F',
            'number=7',
            '-F',
            'cursor=L1',
          ],
          [
            '-F',
            'owner={owner}',
            '-F',
            'repo={repo}',
            '-F',
            'number=7',
            '-F',
            'cursor=T1',
          ],
          ['-F', 'thread=PRRT_1', '-F', 'cursor=C1'],
        ])
        expect(fake.calls[1]?.args.join(' ')).toContain(
          'labels(first: 100, after: $cursor)'
        )
        expect(fake.calls[2]?.args.join(' ')).toContain(
          'reviewThreads(first: 100, after: $cursor)'
        )
        expect(fake.calls[3]?.args.join(' ')).toContain(
          'comments(first: 100, after: $cursor)'
        )
      }),
    }))

  test('fails with invalid-response when a list has a next page and no cursor to read it from', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const long = structuredClone(ANSWER)
        long.data.repository.pullRequest.reviewThreads.pageInfo = page(true)
        const fake = cannedGh([{body: long}])
        const github = yield* GitHub
        const error = yield* github
          .conversation({cwd: '/repo', number: 7, bot: 'operator-review[bot]'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'invalid-response',
        })
        expect(error.message).toContain('no cursor')
      }),
    }))

  test("fails with too-many-items when the bot's reviews run past one page", async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const long = structuredClone(ANSWER)
        long.data.repository.pullRequest.reviews.pageInfo.hasPreviousPage = true
        const fake = cannedGh([{body: long}])
        const github = yield* GitHub
        const error = yield* github
          .conversation({cwd: '/repo', number: 7, bot: 'operator-review[bot]'})
          .pipe(Effect.provideService(GitHub.Gh, fake.gh), Effect.flip)
        expect(error).toMatchObject({
          _tag: 'GitHub.GitHubError',
          reason: 'too-many-items',
        })
        expect(error.message).toContain('reviews of')
      }),
    }))
})
