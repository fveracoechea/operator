import type {WaitForChecksInput} from './checks.ts'
import type {
  CreateIssueCommentInput,
  EditIssueCommentInput,
  IssueCommentsInput,
} from './comments.ts'
import type {ConversationInput} from './conversation.ts'
import type {GitHubError} from './errors.ts'
import type {TestPullRequests} from './make-test.ts'
import type {PostReviewInput, PullRequestInput, ViewerInput} from './make.ts'
import type {
  Checks,
  Conversation,
  IssueComment,
  PostedReview,
  PullRequest,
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
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {makeTest} from './make-test.ts'
import {GHOST, make} from './make.ts'
import {
  branchAuthors,
  branchHead,
  branchPulls,
  commentOnPull,
  createBranch,
  editPull,
  fileBlob,
  openPull,
  resetBranch,
  writeFile,
} from './proposals.ts'
import {SEARCH_PAGE, searchPulls} from './search.ts'
import {Gh} from './settings.ts'

export interface GitHubShape {
  readonly pullRequest: (
    input: PullRequestInput
  ) => Effect.Effect<PullRequest, GitHubError>
  readonly viewer: (input: ViewerInput) => Effect.Effect<string, GitHubError>
  readonly waitForChecks: (
    input: WaitForChecksInput
  ) => Effect.Effect<Checks, GitHubError>
  readonly postReview: (
    input: PostReviewInput
  ) => Effect.Effect<PostedReview, GitHubError>
  readonly conversation: (
    input: ConversationInput
  ) => Effect.Effect<Conversation, GitHubError>
  readonly addLabels: (input: LabelsInput) => Effect.Effect<void, GitHubError>
  readonly removeLabel: (
    input: RemoveLabelInput
  ) => Effect.Effect<void, GitHubError>
  readonly requestTeam: (
    input: RequestTeamInput
  ) => Effect.Effect<void, GitHubError>
  readonly reply: (input: ReplyInput) => Effect.Effect<void, GitHubError>
  readonly resolveThread: (
    input: ResolveThreadInput
  ) => Effect.Effect<void, GitHubError>
  readonly dismissReview: (
    input: DismissReviewInput
  ) => Effect.Effect<void, GitHubError>
  readonly postComment: (
    input: PostCommentInput
  ) => Effect.Effect<void, GitHubError>
  readonly postFileComment: (
    input: PostFileCommentInput
  ) => Effect.Effect<void, GitHubError>
  readonly issueComments: (
    input: IssueCommentsInput
  ) => Effect.Effect<readonly IssueComment[], GitHubError>
  readonly createIssueComment: (
    input: CreateIssueCommentInput
  ) => Effect.Effect<void, GitHubError>
  readonly editIssueComment: (
    input: EditIssueCommentInput
  ) => Effect.Effect<void, GitHubError>
}

/**
 * GitHub as `gh` sees it, the developer's or the bot's: every call goes
 * through `gh api` in a folder of the repo, and returns only domain Schemas.
 */
export class GitHub extends Context.Service<GitHub, GitHubShape>()(
  'operator/modules/github/GitHub'
) {
  static readonly layer = Layer.effect(this, make)
  static readonly layerTest = (pulls: TestPullRequests) =>
    Layer.effect(this, makeTest(pulls))
  static readonly Gh = Gh
  static readonly GHOST = GHOST
  static readonly SEARCH_PAGE = SEARCH_PAGE
  static readonly searchPulls = searchPulls
  static readonly branchHead = branchHead
  static readonly createBranch = createBranch
  static readonly resetBranch = resetBranch
  static readonly branchAuthors = branchAuthors
  static readonly branchPulls = branchPulls
  static readonly fileBlob = fileBlob
  static readonly writeFile = writeFile
  static readonly openPull = openPull
  static readonly editPull = editPull
  static readonly commentOnPull = commentOnPull
}

export type {WaitForChecksInput} from './checks.ts'
export type {
  CreateIssueCommentInput,
  EditIssueCommentInput,
  IssueCommentsInput,
} from './comments.ts'
export type {ConversationInput} from './conversation.ts'
export {GitHubError} from './errors.ts'
export type {TestPullRequest, TestPullRequests, TestWrite} from './make-test.ts'
export type {PostReviewInput, PullRequestInput, ViewerInput} from './make.ts'
export type {
  BranchAuthorsInput,
  BranchFileInput,
  BranchInput,
  OpenPullInput,
  PullTextInput,
  SetBranchInput,
  WriteFileInput,
} from './proposals.ts'
export type {SearchPullsInput} from './search.ts'
export {
  BranchPull,
  Checks,
  Conversation,
  FileComment,
  GitHubErrorReason,
  InlineComment,
  IssueComment,
  LabelEvent,
  Login,
  NewReview,
  PostedReview,
  PullActivity,
  PullRequest,
  PullReview,
  PullSearch,
  ReviewEvent,
  ReviewThread,
  SubmittedReview,
  ThreadComment,
} from './schemas.ts'
export type {GhInput, GhResult} from './settings.ts'
export type {
  DismissReviewInput,
  LabelsInput,
  PostCommentInput,
  PostFileCommentInput,
  RemoveLabelInput,
  ReplyInput,
  RequestTeamInput,
  ResolveThreadInput,
} from './writes.ts'
