import type {Conversation} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {GitHubError} from './errors.ts'
import {graphql} from './gh.ts'

export interface ConversationInput {
  readonly cwd: string
  readonly number: number
  readonly bot: string
}

const LABEL_FIELDS = `pageInfo { hasNextPage endCursor } nodes { name }`

const COMMENT_FIELDS = `pageInfo { hasNextPage endCursor }
            nodes { databaseId body url author { __typename login } }`

const THREAD_FIELDS = `pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved path line startLine originalLine originalStartLine
          resolvedBy { login }
          comments(first: 100) {
            ${COMMENT_FIELDS}
          }
        }`

/**
 * The reviews are the bot's own, which `author` takes by its REST login with
 * `[bot]`, and fail past one page rather than read part of them as the whole;
 * the label events are the latest 100, and the other lists are read page by
 * page.
 */
const CONVERSATION = `query($owner: String!, $repo: String!, $number: Int!, $bot: String!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      labels(first: 100) { ${LABEL_FIELDS} }
      reviews(last: 100, author: $bot) {
        pageInfo { hasPreviousPage }
        nodes { databaseId state body author { __typename login } }
      }
      reviewThreads(first: 100) {
        ${THREAD_FIELDS}
      }
      timelineItems(last: 100, itemTypes: [LABELED_EVENT]) {
        nodes {
          ... on LabeledEvent { actor { __typename login } label { name } }
        }
      }
    }
  }
}`

const MORE_LABELS = `query($owner: String!, $repo: String!, $number: Int!, $cursor: String!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      labels(first: 100, after: $cursor) { ${LABEL_FIELDS} }
    }
  }
}`

const MORE_THREADS = `query($owner: String!, $repo: String!, $number: Int!, $cursor: String!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $cursor) {
        ${THREAD_FIELDS}
      }
    }
  }
}`

const MORE_COMMENTS = `query($thread: ID!, $cursor: String!) {
  node(id: $thread) {
    ... on PullRequestReviewThread {
      comments(first: 100, after: $cursor) {
        ${COMMENT_FIELDS}
      }
    }
  }
}`

const Actor = Schema.NullOr(
  Schema.Struct({__typename: Schema.String, login: Schema.String})
)

const PageInfo = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
})

const Line = Schema.NullOr(Schema.Int)

const Labels = Schema.Struct({
  pageInfo: PageInfo,
  nodes: Schema.Array(Schema.Struct({name: Schema.String})),
})

const Comments = Schema.Struct({
  pageInfo: PageInfo,
  nodes: Schema.Array(
    Schema.Struct({
      databaseId: Schema.Int,
      body: Schema.String,
      url: Schema.String,
      author: Actor,
    })
  ),
})

const Threads = Schema.Struct({
  pageInfo: PageInfo,
  nodes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      isResolved: Schema.Boolean,
      path: Schema.String,
      line: Line,
      startLine: Line,
      originalLine: Line,
      originalStartLine: Line,
      resolvedBy: Schema.NullOr(Schema.Struct({login: Schema.String})),
      comments: Comments,
    })
  ),
})

const ConversationData = Schema.Struct({
  data: Schema.Struct({
    repository: Schema.Struct({
      pullRequest: Schema.Struct({
        labels: Labels,
        reviews: Schema.Struct({
          pageInfo: Schema.Struct({hasPreviousPage: Schema.Boolean}),
          nodes: Schema.Array(
            Schema.Struct({
              databaseId: Schema.Int,
              state: Schema.String,
              body: Schema.String,
              author: Actor,
            })
          ),
        }),
        reviewThreads: Threads,
        timelineItems: Schema.Struct({
          nodes: Schema.Array(
            Schema.Struct({
              actor: Schema.optionalKey(Actor),
              label: Schema.optionalKey(Schema.Struct({name: Schema.String})),
            })
          ),
        }),
      }),
    }),
  }),
})

const MoreLabels = Schema.Struct({
  data: Schema.Struct({
    repository: Schema.Struct({
      pullRequest: Schema.Struct({labels: Labels}),
    }),
  }),
})

const MoreThreads = Schema.Struct({
  data: Schema.Struct({
    repository: Schema.Struct({
      pullRequest: Schema.Struct({reviewThreads: Threads}),
    }),
  }),
})

const MoreComments = Schema.Struct({
  data: Schema.Struct({node: Schema.Struct({comments: Comments})}),
})

type PullData =
  (typeof ConversationData.Type)['data']['repository']['pullRequest']

/** The login GitHub shows for a deleted account. */
const GHOST = 'ghost'

type Actor = typeof Actor.Type

/** GraphQL drops the `[bot]` that REST and the Round's settings name an app by. */
function loginOf(actor: Actor) {
  if (actor === null) return GHOST
  return actor.__typename === 'Bot' ? `${actor.login}[bot]` : actor.login
}

interface Page<A> {
  readonly pageInfo: typeof PageInfo.Type
  readonly nodes: readonly A[]
}

interface EveryInput<A> {
  readonly request: string
  readonly first: Page<A>
  readonly more: (cursor: string) => Effect.Effect<Page<A>, GitHubError>
}

/** Every item of a list, whose pages after the first are read one by one. */
const every = Effect.fnUntraced(function* <A>(input: EveryInput<A>) {
  const {request, first, more} = input
  const nodes = [...first.nodes]
  let {pageInfo} = first
  while (pageInfo.hasNextPage) {
    const cursor = pageInfo.endCursor
    if (cursor === undefined || cursor === null)
      return yield* new GitHubError({
        reason: 'invalid-response',
        request,
        detail: 'A list has a next page and no cursor to read it from.',
      })
    const page = yield* more(cursor)
    nodes.push(...page.nodes)
    ;({pageInfo} = page)
  }
  return nodes
})

interface WholeInput {
  readonly cwd: string
  readonly number: number
  readonly pull: PullData
}

/** The pull request with every label, thread and thread comment read. */
const whole = Effect.fnUntraced(function* (input: WholeInput) {
  const {cwd, number, pull} = input
  const request = `api graphql (conversation ${number})`
  const place = {owner: '{owner}', repo: '{repo}', number}
  const labels = yield* every({
    request,
    first: pull.labels,
    more: cursor =>
      graphql({
        cwd,
        name: `conversation ${number} labels`,
        query: MORE_LABELS,
        variables: {...place, cursor},
        schema: MoreLabels,
      }).pipe(Effect.map(({data}) => data.repository.pullRequest.labels)),
  })
  const threads = yield* every({
    request,
    first: pull.reviewThreads,
    more: cursor =>
      graphql({
        cwd,
        name: `conversation ${number} threads`,
        query: MORE_THREADS,
        variables: {...place, cursor},
        schema: MoreThreads,
      }).pipe(
        Effect.map(({data}) => data.repository.pullRequest.reviewThreads)
      ),
  })
  const full = yield* Effect.forEach(
    threads,
    thread =>
      every({
        request,
        first: thread.comments,
        more: cursor =>
          graphql({
            cwd,
            name: `conversation ${number} thread ${thread.id}`,
            query: MORE_COMMENTS,
            variables: {thread: thread.id, cursor},
            schema: MoreComments,
          }).pipe(Effect.map(({data}) => data.node.comments)),
      }).pipe(
        Effect.map(nodes => ({
          ...thread,
          comments: {...thread.comments, nodes},
        }))
      ),
    {concurrency: 1}
  )
  return {
    ...pull,
    labels: {...pull.labels, nodes: labels},
    reviewThreads: {...pull.reviewThreads, nodes: full},
  } satisfies PullData
})

function conversationOf(pull: PullData): Conversation {
  return {
    reviews: pull.reviews.nodes.map(review => ({
      id: review.databaseId,
      state: review.state,
      author: loginOf(review.author),
      body: review.body,
    })),
    threads: pull.reviewThreads.nodes.map(thread => ({
      id: thread.id,
      resolved: thread.isResolved,
      ...(thread.resolvedBy === null
        ? {}
        : {resolvedBy: thread.resolvedBy.login}),
      path: thread.path,
      line:
        thread.startLine ??
        thread.line ??
        thread.originalStartLine ??
        thread.originalLine ??
        0,
      comments: thread.comments.nodes.map(comment => ({
        id: comment.databaseId,
        author: loginOf(comment.author),
        body: comment.body,
        url: comment.url,
      })),
    })),
    labels: pull.labels.nodes.map(({name}) => name),
    labelEvents: pull.timelineItems.nodes.flatMap(({actor, label}) =>
      actor === undefined || label === undefined
        ? []
        : [{label: label.name, actor: loginOf(actor)}]
    ),
  }
}

/**
 * A pull request's reviews, threads and labels, read in one GraphQL query, and
 * one more for each page past the first 100 of a list.
 */
export const conversation = Effect.fn('GitHub.conversation')(function* (
  input: ConversationInput
) {
  const {cwd, number, bot} = input
  const request = `api graphql (conversation ${number})`
  const {data} = yield* graphql({
    cwd,
    name: 'conversation',
    query: CONVERSATION,
    variables: {owner: '{owner}', repo: '{repo}', number, bot},
    schema: ConversationData,
  })
  const pull = data.repository.pullRequest
  if (pull.reviews.pageInfo.hasPreviousPage)
    return yield* new GitHubError({
      reason: 'too-many-items',
      request,
      detail: `The bot's reviews of pull request ${number} run past the 100 a Round reads.`,
    })
  const read = yield* whole({cwd, number, pull})
  return conversationOf(read)
})
