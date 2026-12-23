import type {PullActivity} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {graphql} from './gh.ts'

const PULLS = 20
const THREADS = 100
const COMMENTS = 50
const REVIEWS = 50
const LABELS = 50

const QUERY = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: ${PULLS}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        url
        merged
        closed
        author { __typename login }
        reviews(first: ${REVIEWS}) {
          pageInfo { hasNextPage }
          nodes { author { __typename login } state submittedAt body }
        }
        timelineItems(itemTypes: [LABELED_EVENT], first: ${LABELS}) {
          pageInfo { hasNextPage }
          nodes { ... on LabeledEvent { label { name } } }
        }
        reviewThreads(first: ${THREADS}) {
          pageInfo { hasNextPage }
          nodes {
            isResolved
            resolvedBy { login }
            comments(first: ${COMMENTS}) {
              pageInfo { hasNextPage }
              nodes { url body author { __typename login } }
            }
          }
        }
      }
    }
  }
}`

const More = Schema.Struct({hasNextPage: Schema.Boolean})
const Actor = Schema.NullOr(
  Schema.Struct({__typename: Schema.String, login: Schema.String})
)

/**
 * GraphQL drops the `[bot]` that REST and the workflow's settings name an app
 * by.
 */
function loginOf(actor: typeof Actor.Type) {
  if (actor === null) return ''
  return actor.__typename === 'Bot' ? `${actor.login}[bot]` : actor.login
}

const WirePull = Schema.Struct({
  url: Schema.String,
  merged: Schema.Boolean,
  closed: Schema.Boolean,
  author: Actor,
  reviews: Schema.Struct({
    pageInfo: More,
    nodes: Schema.Array(
      Schema.Struct({
        author: Actor,
        state: Schema.String,
        submittedAt: Schema.NullOr(Schema.String),
        body: Schema.String,
      })
    ),
  }),
  timelineItems: Schema.Struct({
    pageInfo: More,
    nodes: Schema.Array(
      Schema.Struct({
        label: Schema.Struct({name: Schema.String}).pipe(
          Schema.NullOr,
          Schema.optionalKey
        ),
      })
    ),
  }),
  reviewThreads: Schema.Struct({
    pageInfo: More,
    nodes: Schema.Array(
      Schema.Struct({
        isResolved: Schema.Boolean,
        resolvedBy: Schema.NullOr(Schema.Struct({login: Schema.String})),
        comments: Schema.Struct({
          pageInfo: More,
          nodes: Schema.Array(
            Schema.Struct({
              url: Schema.String,
              body: Schema.String,
              author: Actor,
            })
          ),
        }),
      })
    ),
  }),
})
type WirePull = typeof WirePull.Type

const Search = Schema.Struct({
  data: Schema.Struct({
    search: Schema.Struct({
      issueCount: Schema.Int,
      pageInfo: Schema.Struct({
        hasNextPage: Schema.Boolean,
        endCursor: Schema.NullOr(Schema.String),
      }),
      nodes: Schema.Array(WirePull),
    }),
  }),
})

function cutOf(node: WirePull) {
  return {
    ...(node.reviewThreads.pageInfo.hasNextPage ? {threads: THREADS} : {}),
    ...(node.reviewThreads.nodes.some(t => t.comments.pageInfo.hasNextPage)
      ? {comments: COMMENTS}
      : {}),
    ...(node.reviews.pageInfo.hasNextPage ? {reviews: REVIEWS} : {}),
    ...(node.timelineItems.pageInfo.hasNextPage ? {labels: LABELS} : {}),
  }
}

function activityOf(node: WirePull): PullActivity {
  return {
    url: node.url,
    author: loginOf(node.author),
    merged: node.merged,
    closed: node.closed,
    reviews: node.reviews.nodes.flatMap(review =>
      review.submittedAt === null
        ? []
        : [
            {
              author: loginOf(review.author),
              state: review.state,
              submittedAt: review.submittedAt,
              body: review.body,
            },
          ]
    ),
    labeled: node.timelineItems.nodes.flatMap(item =>
      item.label === undefined || item.label === null ? [] : [item.label.name]
    ),
    threads: node.reviewThreads.nodes.map(thread => ({
      url: thread.comments.nodes[0]?.url ?? node.url,
      resolved: thread.isResolved,
      ...(thread.resolvedBy === null
        ? {}
        : {resolvedBy: thread.resolvedBy.login}),
      comments: thread.comments.nodes.map(comment => ({
        url: comment.url,
        body: comment.body,
        author: loginOf(comment.author),
      })),
    })),
    cut: cutOf(node),
  }
}

/**
 * One page of a search: `repo` as owner/name, `since` as the first day of the
 * window in YYYY-MM-DD, and `after` as the `next` of the page before this one.
 */
export interface SearchPullsInput {
  readonly cwd: string
  readonly repo: string
  readonly since: string
  readonly after?: string
}

/** The most pull requests one page of {@link searchPulls} holds. */
export const SEARCH_PAGE = PULLS

export const searchPulls = Effect.fn('GitHub.searchPulls')(function* (
  input: SearchPullsInput
) {
  const {cwd, repo, since, after} = input
  const {search} = (yield* graphql({
    cwd,
    name: `search ${repo}`,
    query: QUERY,
    variables: {
      q: `repo:${repo} is:pr updated:>=${since}`,
      ...(after === undefined ? {} : {after}),
    },
    schema: Search,
  })).data
  const {hasNextPage, endCursor} = search.pageInfo
  return {
    total: search.issueCount,
    pulls: search.nodes.map(node => activityOf(node)),
    ...(hasNextPage && endCursor !== null ? {next: endCursor} : {}),
  }
})
