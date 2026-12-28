import type {
  CreateIssueCommentInput,
  EditIssueCommentInput,
} from './comments.ts'
import type {GitHubShape} from './main.ts'
import type {PostReviewInput} from './make.ts'
import type {
  Checks,
  Conversation,
  FileComment,
  GitHubErrorReason,
  IssueComment,
  NewReview,
  PullRequest,
  ReviewThread,
} from './schemas.ts'
import type {
  DismissReviewInput,
  LabelsInput,
  PostCommentInput,
  PostFileCommentInput,
  RemoveLabelInput,
  ReplyInput,
  RequestTeamInput,
  ResolveThreadInput,
} from './writes.ts'

import {Effect, Ref} from 'effect'

import {GitHubError} from './errors.ts'
import {GHOST} from './make.ts'

/**
 * A pull request the fake knows, with what the wait for its checks decides and
 * what its conversation holds before the run.
 */
export interface TestPullRequest {
  readonly pull: PullRequest
  readonly checks?: Checks
  readonly conversation?: Conversation
  readonly issueComments?: readonly IssueComment[]
}

/** One write the fake took, in the order it took them. */
export type TestWrite =
  | {
      readonly _tag: 'Review'
      readonly number: number
      readonly review: NewReview
    }
  | {readonly _tag: 'Labels'; readonly input: LabelsInput}
  | {readonly _tag: 'RemoveLabel'; readonly input: RemoveLabelInput}
  | {readonly _tag: 'RequestTeam'; readonly input: RequestTeamInput}
  | {readonly _tag: 'Reply'; readonly input: ReplyInput}
  | {readonly _tag: 'ResolveThread'; readonly input: ResolveThreadInput}
  | {readonly _tag: 'DismissReview'; readonly input: DismissReviewInput}
  | {readonly _tag: 'Comment'; readonly input: PostCommentInput}
  | {readonly _tag: 'FileComment'; readonly input: PostFileCommentInput}
  | {readonly _tag: 'IssueComment'; readonly input: CreateIssueCommentInput}
  | {readonly _tag: 'EditIssueComment'; readonly input: EditIssueCommentInput}

type AloneWrite =
  | Extract<TestWrite, {readonly _tag: 'Comment'}>
  | Extract<TestWrite, {readonly _tag: 'FileComment'}>

/**
 * The fake's pull requests, the login it posts as, the reviews and writes it
 * records, and the writes it rejects with a reason.
 */
export interface TestPullRequests {
  readonly pulls: readonly TestPullRequest[]
  readonly viewer?: string
  readonly posted?: PostReviewInput[]
  readonly writes?: TestWrite[]
  readonly reject?: (write: TestWrite) => GitHubErrorReason | undefined
}

interface KnownInput {
  readonly pulls: readonly TestPullRequest[]
  readonly number: number
}

function known(input: KnownInput) {
  const {pulls, number} = input
  const found = pulls.find(({pull}) => pull.number === number)
  return found === undefined
    ? Effect.fail(
        new GitHubError({
          reason: 'not-found',
          request: `api GET repos/{owner}/{repo}/pulls/${number}`,
          detail: 'Not Found (HTTP 404)',
        })
      )
    : Effect.succeed(found)
}

const EMPTY: Conversation = {
  reviews: [],
  threads: [],
  labels: [],
  labelEvents: [],
}

const STATES = {
  APPROVE: 'APPROVED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
  COMMENT: 'COMMENTED',
} as const

/** The fake's comment ids, past any id a test's conversation holds. */
const FIRST_ID = 9000

interface Store {
  readonly conversations: Ref.Ref<ReadonlyMap<number, Conversation>>
  readonly issueComments: Ref.Ref<ReadonlyMap<number, readonly IssueComment[]>>
  readonly reviews: Ref.Ref<number>
  readonly ids: Ref.Ref<number>
}

/**
 * GitHub with no network: it knows the given pull requests, passes their
 * checks unless told otherwise, keeps each conversation and applies each write
 * to it, and rejects an approval or a change request on the viewer's own pull
 * request as GitHub does.
 */
export function makeTest(input: TestPullRequests) {
  const {pulls, posted = [], writes = [], reject} = input
  const viewer = input.viewer ?? 'operator-review[bot]'
  return Effect.gen(function* () {
    const store: Store = {
      conversations: yield* Ref.make<ReadonlyMap<number, Conversation>>(
        new Map(
          pulls.map(({pull, conversation}) => [
            pull.number,
            conversation ?? EMPTY,
          ])
        )
      ),
      issueComments: yield* Ref.make<
        ReadonlyMap<number, readonly IssueComment[]>
      >(
        new Map(
          pulls.map(({pull, issueComments = []}) => [
            pull.number,
            issueComments,
          ])
        )
      ),
      reviews: yield* Ref.make(0),
      ids: yield* Ref.make(FIRST_ID),
    }

    const take = Effect.fnUntraced(function* (write: TestWrite) {
      const reason = reject?.(write)
      if (reason !== undefined)
        return yield* new GitHubError({
          reason,
          request: `test ${write._tag}`,
          detail: `The test rejects this ${write._tag}.`,
        })
      writes.push(write)
      return undefined
    })

    const nextId = Ref.updateAndGet(store.ids, n => n + 1)

    interface ChangeInput {
      readonly number: number
      readonly change: (conversation: Conversation) => Conversation
    }

    function change(changeInput: ChangeInput) {
      const {number} = changeInput
      return Ref.update(
        store.conversations,
        map =>
          new Map([
            ...map,
            [number, changeInput.change(map.get(number) ?? EMPTY)],
          ])
      )
    }

    interface ThreadOfInput {
      readonly comment: NewReview['comments'][number] | FileComment
      readonly id: number
      readonly url: string
    }

    function threadOf(threadInput: ThreadOfInput): ReviewThread {
      const {comment, id, url} = threadInput
      return {
        id: `PRRT_${id}`,
        resolved: false,
        path: comment.path,
        line: 'line' in comment ? (comment.startLine ?? comment.line) : 0,
        comments: [
          {
            id,
            author: viewer,
            body: comment.body,
            url: `${url}#discussion_r${id}`,
          },
        ],
      }
    }

    const postReview = Effect.fn('GitHubTest.postReview')(function* (
      request: PostReviewInput
    ) {
      const {pull} = yield* known({pulls, number: request.number})
      const own = pull.author !== GHOST && pull.author === viewer
      if (own && request.review.event !== 'COMMENT')
        return yield* new GitHubError({
          reason: 'unprocessable',
          request: `api POST pulls/${request.number}/reviews`,
          detail: 'Can not approve your own pull request',
        })
      yield* take({
        _tag: 'Review',
        number: request.number,
        review: request.review,
      })
      posted.push(request)
      const id = yield* Ref.updateAndGet(store.reviews, n => n + 1)
      const threads: ReviewThread[] = []
      for (const comment of request.review.comments) {
        const commentId = yield* nextId
        threads.push(threadOf({comment, id: commentId, url: pull.url}))
      }
      yield* change({
        number: request.number,
        change: conversation => ({
          ...conversation,
          reviews: [
            ...conversation.reviews,
            {
              id,
              state: STATES[request.review.event],
              author: viewer,
              body: request.review.body,
            },
          ],
          threads: [...conversation.threads, ...threads],
        }),
      })
      return {id, url: `${pull.url}#pullrequestreview-${id}`}
    })

    const alone = Effect.fnUntraced(function* (write: AloneWrite) {
      const {number, comment} = write.input
      const {pull} = yield* known({pulls, number})
      yield* take(write)
      const id = yield* nextId
      yield* change({
        number,
        change: conversation => ({
          ...conversation,
          threads: [
            ...conversation.threads,
            threadOf({comment, id, url: pull.url}),
          ],
        }),
      })
    })

    return {
      pullRequest: request =>
        Effect.map(known({pulls, number: request.number}), ({pull}) => pull),
      viewer: () => Effect.succeed(viewer),
      waitForChecks: wait =>
        Effect.succeed(
          pulls.find(({pull}) => pull.headSha === wait.sha)?.checks ?? {
            _tag: 'Passed',
            checks: [],
          }
        ),
      postReview,
      conversation: request =>
        Effect.gen(function* () {
          yield* known({pulls, number: request.number})
          const map = yield* Ref.get(store.conversations)
          return map.get(request.number) ?? EMPTY
        }),
      addLabels: labels =>
        Effect.gen(function* () {
          yield* take({_tag: 'Labels', input: labels})
          yield* change({
            number: labels.number,
            change: conversation => ({
              ...conversation,
              labels: [...new Set([...conversation.labels, ...labels.labels])],
              labelEvents: [
                ...conversation.labelEvents,
                ...labels.labels.map(label => ({label, actor: viewer})),
              ],
            }),
          })
        }),
      removeLabel: removal =>
        Effect.gen(function* () {
          yield* take({_tag: 'RemoveLabel', input: removal})
          yield* change({
            number: removal.number,
            change: conversation => ({
              ...conversation,
              labels: conversation.labels.filter(
                label => label !== removal.label
              ),
            }),
          })
        }),
      requestTeam: request =>
        take({_tag: 'RequestTeam', input: request}).pipe(Effect.asVoid),
      reply: answer =>
        Effect.gen(function* () {
          yield* take({_tag: 'Reply', input: answer})
          const id = yield* nextId
          yield* change({
            number: answer.number,
            change: conversation => ({
              ...conversation,
              threads: conversation.threads.map(thread =>
                thread.comments[0]?.id === answer.commentId
                  ? {
                      ...thread,
                      comments: [
                        ...thread.comments,
                        {
                          id,
                          author: viewer,
                          body: answer.body,
                          url: `#discussion_r${id}`,
                        },
                      ],
                    }
                  : thread
              ),
            }),
          })
        }),
      resolveThread: resolution =>
        Effect.gen(function* () {
          yield* take({_tag: 'ResolveThread', input: resolution})
          const map = yield* Ref.get(store.conversations)
          for (const [number] of map)
            yield* change({
              number,
              change: conversation => ({
                ...conversation,
                threads: conversation.threads.map(thread =>
                  thread.id === resolution.thread
                    ? {
                        ...thread,
                        resolved: true,
                        resolvedBy: viewer.replace(/\[bot\]$/u, ''),
                      }
                    : thread
                ),
              }),
            })
        }),
      dismissReview: dismissal =>
        take({_tag: 'DismissReview', input: dismissal}).pipe(Effect.asVoid),
      postComment: comment => alone({_tag: 'Comment', input: comment}),
      postFileComment: comment => alone({_tag: 'FileComment', input: comment}),
      issueComments: request =>
        Effect.gen(function* () {
          yield* known({pulls, number: request.number})
          const map = yield* Ref.get(store.issueComments)
          return map.get(request.number) ?? []
        }),
      createIssueComment: comment =>
        Effect.gen(function* () {
          yield* known({pulls, number: comment.number})
          yield* take({_tag: 'IssueComment', input: comment})
          const id = yield* nextId
          yield* Ref.update(
            store.issueComments,
            map =>
              new Map([
                ...map,
                [
                  comment.number,
                  [
                    ...(map.get(comment.number) ?? []),
                    {id, author: viewer, bot: true, body: comment.body},
                  ],
                ],
              ])
          )
        }),
      editIssueComment: edit =>
        Effect.gen(function* () {
          yield* take({_tag: 'EditIssueComment', input: edit})
          yield* Ref.update(
            store.issueComments,
            map =>
              new Map(
                [...map].map(([number, comments]) => [
                  number,
                  comments.map(comment =>
                    comment.id === edit.commentId
                      ? {...comment, body: edit.body}
                      : comment
                  ),
                ])
              )
          )
        }),
    } satisfies GitHubShape
  })
}
