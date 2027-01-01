import {Schema} from 'effect'

import {Sha} from '../git/main.ts'
import {
  ChecksNotPassedVerdict,
  IncompleteReviewer,
  RosterId,
} from './schemas.ts'

export class InvalidSettings extends Schema.TaggedError<InvalidSettings>()(
  'Review.InvalidSettings',
  {message: Schema.String}
) {}

/**
 * A mutation testing shard that did not complete, so a rerun runs it again,
 * with the lines it had found by then.
 */
export class MutationIncomplete extends Schema.TaggedError<MutationIncomplete>()(
  'Review.MutationIncomplete',
  {
    reason: Schema.String,
    found: Schema.optionalKey(
      Schema.Struct({
        survivors: Schema.Array(Schema.String),
        untested: Schema.Array(Schema.String),
        notTested: Schema.Array(Schema.String),
      })
    ),
  }
) {
  override get message() {
    return `Mutation testing did not complete: ${this.reason}`
  }
}

/**
 * The head commit's checks did not pass, which stops the run; it is an error
 * rather than a result, so no Step Record keeps a verdict the checks can still
 * change on the same commit.
 */
export class ChecksNotPassed extends Schema.TaggedError<ChecksNotPassed>()(
  'Review.ChecksNotPassed',
  {checks: ChecksNotPassedVerdict}
) {}

/**
 * A gate command failed or ran out of time, which stops the run; it is an error
 * rather than a result, so no Step Record replays a failure that a fixed
 * environment would not repeat on the same tree.
 */
export class GateFailed extends Schema.TaggedError<GateFailed>()(
  'Review.GateFailed',
  {
    command: Schema.String,
    exitCode: Schema.Int,
    output: Schema.String,
    cwd: Schema.optionalKey(Schema.String),
    timedOut: Schema.optionalKey(Schema.String),
    truncated: Schema.optionalKey(Schema.Boolean),
    log: Schema.optionalKey(Schema.String),
  }
) {}

/** A decision on a draft that names a finding the draft does not keep. */
export class InvalidDecision extends Schema.TaggedError<InvalidDecision>()(
  'Review.InvalidDecision',
  {message: Schema.String}
) {}

/** A Round event that the pull request's state does not accept. */
export class InvalidTransition extends Schema.TaggedError<InvalidTransition>()(
  'Review.InvalidTransition',
  {state: Schema.String, event: Schema.String, reason: Schema.String}
) {
  override get message() {
    return `${this.event} in ${this.state}: ${this.reason}`
  }
}

/** The developer quit the Approval Step, so nothing was approved or posted. */
export class ApprovalQuit extends Schema.TaggedError<ApprovalQuit>()(
  'Review.ApprovalQuit',
  {}
) {
  override get message() {
    return 'The approval was quit, so nothing was posted. Continue the run to approve it again.'
  }
}

/** Reviewers that ran in a CI job and gave no report, which fails that job. */
export class ReviewersIncomplete extends Schema.TaggedError<ReviewersIncomplete>()(
  'Review.ReviewersIncomplete',
  {reviewers: Schema.Array(IncompleteReviewer)}
) {
  override get message() {
    const named = this.reviewers.map(
      ({reviewer, reason}) => `${reviewer} (${reason})`
    )
    return `${named.join(', ')} gave no report. Re-run the failed jobs to retry only them, and the post job posts the Round once they report.`
  }
}

/**
 * A Round whose Reviewers have no Step Record yet on an attempt before the
 * last, so the post job posts nothing until a re-run retries them.
 */
export class RoundHeld extends Schema.TaggedError<RoundHeld>()(
  'Review.RoundHeld',
  {
    reviewers: Schema.Array(RosterId),
    run: Schema.Int,
    attempt: Schema.Int,
    last: Schema.Int,
  }
) {
  override get message() {
    return `The Round of run ${this.run} waits on ${this.reviewers.join(', ')}, which gave no report on attempt ${this.attempt}. Re-run the failed jobs of that run to retry only them. Attempt ${this.last} posts the Round with them as not completed.`
  }
}

/**
 * The pull request's head is no longer the commit the draft reviewed, so
 * nothing was posted on commits no Reviewer read.
 */
export class HeadMoved extends Schema.TaggedError<HeadMoved>()(
  'Review.HeadMoved',
  {number: Schema.Int, reviewed: Sha, head: Sha}
) {
  override get message() {
    return `Pull request #${this.number} is now at ${this.head.slice(0, 7)}, and the draft reviewed ${this.reviewed.slice(0, 7)}, so nothing was posted. Run the review again: operator workflow code-review --pr ${this.number} --records fresh`
  }
}
