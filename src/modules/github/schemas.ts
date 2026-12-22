import {Schema} from 'effect'

import {Sha} from '../git/main.ts'

/** Why a `gh` call failed. */
export const GitHubErrorReason = Schema.Literals([
  'gh-missing',
  'unauthenticated',
  'forbidden',
  'rate-limited',
  'not-found',
  'unprocessable',
  'invalid-response',
  'too-many-items',
  'failed',
])
export type GitHubErrorReason = typeof GitHubErrorReason.Type

/** The facts of one pull request that a review reads. */
export const PullRequest = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  url: Schema.String,
  author: Schema.String,
  headSha: Sha,
  baseBranch: Schema.String,
  viewerDidAuthor: Schema.Boolean,
})
export type PullRequest = typeof PullRequest.Type

/**
 * What the wait for the head commit's checks decided: every check passed, one
 * failed, a check never appeared, or checks still ran at the timeout.
 */
export const Checks = Schema.TaggedUnion({
  Passed: {checks: Schema.Array(Schema.String)},
  Failed: {check: Schema.String, conclusion: Schema.String},
  Missing: {names: Schema.Array(Schema.String)},
  TimedOut: {pending: Schema.Array(Schema.String)},
})
export type Checks = typeof Checks.Type

export const ReviewEvent = Schema.Literals([
  'APPROVE',
  'REQUEST_CHANGES',
  'COMMENT',
])
export type ReviewEvent = typeof ReviewEvent.Type

/** An inline comment on the head's lines `startLine` to `line`. */
export const InlineComment = Schema.Struct({
  path: Schema.String,
  line: Schema.Int,
  startLine: Schema.optionalKey(Schema.Int),
  body: Schema.String,
})
export type InlineComment = typeof InlineComment.Type

/** A comment on a whole file of the pull request, which names no line. */
export const FileComment = Schema.Struct({
  path: Schema.String,
  body: Schema.String,
})
export type FileComment = typeof FileComment.Type

/** One review to post on a pull request's commit. */
export const NewReview = Schema.Struct({
  commit: Sha,
  event: ReviewEvent,
  body: Schema.String,
  comments: Schema.Array(InlineComment),
})
export type NewReview = typeof NewReview.Type

export const PostedReview = Schema.Struct({id: Schema.Int, url: Schema.String})
export type PostedReview = typeof PostedReview.Type

/**
 * A login as REST prints it, so an app's account ends in `[bot]` whichever API
 * read it.
 */
export const Login = Schema.String
export type Login = typeof Login.Type

/**
 * One comment of a pull request's conversation, outside any review, with the
 * login that posted it and whether that account is a bot.
 */
export const IssueComment = Schema.Struct({
  id: Schema.Int,
  author: Login,
  bot: Schema.Boolean,
  body: Schema.String,
})
export type IssueComment = typeof IssueComment.Type

/** One review on a pull request, with the login that posted it. */
export const PullReview = Schema.Struct({
  id: Schema.Int,
  state: Schema.String,
  author: Login,
  body: Schema.String,
})
export type PullReview = typeof PullReview.Type

/** One comment of a review thread, the finding first and its replies after. */
export const ThreadComment = Schema.Struct({
  id: Schema.Int,
  author: Login,
  body: Schema.String,
  url: Schema.String,
})
export type ThreadComment = typeof ThreadComment.Type

/**
 * One review thread, at the first line it names, or its original line once a
 * push outdated it, or line 0 when it is on the whole file.
 */
export const ReviewThread = Schema.Struct({
  id: Schema.String,
  resolved: Schema.Boolean,
  resolvedBy: Schema.optionalKey(Login),
  path: Schema.String,
  line: Schema.Int,
  comments: Schema.Array(ThreadComment),
})
export type ReviewThread = typeof ReviewThread.Type

/** Who added a label, oldest first. */
export const LabelEvent = Schema.Struct({label: Schema.String, actor: Login})
export type LabelEvent = typeof LabelEvent.Type

/**
 * What a pull request's reviewers and people said on it: its latest reviews and
 * threads, its labels, and who added each label.
 */
export const Conversation = Schema.Struct({
  reviews: Schema.Array(PullReview),
  threads: Schema.Array(ReviewThread),
  labels: Schema.Array(Schema.String),
  labelEvents: Schema.Array(LabelEvent),
})
export type Conversation = typeof Conversation.Type

/** One review of a pull request in a search, with when it was submitted. */
export const SubmittedReview = Schema.Struct({
  author: Login,
  state: Schema.String,
  submittedAt: Schema.String,
  body: Schema.String,
})
export type SubmittedReview = typeof SubmittedReview.Type

/**
 * What happened on one pull request of a search: its reviews, each label added
 * to it, and its threads at their first comment, where `cut` holds how many of
 * each the read stopped at when the pull request has more.
 */
export const PullActivity = Schema.Struct({
  url: Schema.String,
  author: Login,
  merged: Schema.Boolean,
  closed: Schema.Boolean,
  reviews: Schema.Array(SubmittedReview),
  labeled: Schema.Array(Schema.String),
  threads: Schema.Array(
    Schema.Struct({
      url: Schema.String,
      resolved: Schema.Boolean,
      resolvedBy: Schema.optionalKey(Login),
      comments: Schema.Array(
        Schema.Struct({url: Schema.String, body: Schema.String, author: Login})
      ),
    })
  ),
  cut: Schema.Struct({
    threads: Schema.optionalKey(Schema.Int),
    comments: Schema.optionalKey(Schema.Int),
    reviews: Schema.optionalKey(Schema.Int),
    labels: Schema.optionalKey(Schema.Int),
  }),
})
export type PullActivity = typeof PullActivity.Type

/**
 * One page of a repository's pull requests updated since a day, with how many
 * the search matched and the cursor of the next page when there is one.
 */
export const PullSearch = Schema.Struct({
  total: Schema.Int,
  pulls: Schema.Array(PullActivity),
  next: Schema.optionalKey(Schema.String),
})
export type PullSearch = typeof PullSearch.Type

/** A pull request of one branch, with the time it closed when it did. */
export const BranchPull = Schema.Struct({
  number: Schema.Int,
  url: Schema.String,
  open: Schema.Boolean,
  closedAt: Schema.optionalKey(Schema.String),
})
export type BranchPull = typeof BranchPull.Type
