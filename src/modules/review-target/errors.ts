import {Schema} from 'effect'

export class BaseNotFound extends Schema.TaggedError<BaseNotFound>()(
  'ReviewTarget.BaseNotFound',
  {base: Schema.String}
) {
  override get message() {
    return `The base ${this.base} names no commit. Pass a branch or commit with --base.`
  }
}

export class NoDefaultBase extends Schema.TaggedError<NoDefaultBase>()(
  'ReviewTarget.NoDefaultBase',
  {}
) {
  override get message() {
    return 'origin/HEAD is not set, so there is no default base branch. Pass --base, or run `git remote set-head origin --auto`.'
  }
}

export class NoMergeBase extends Schema.TaggedError<NoMergeBase>()(
  'ReviewTarget.NoMergeBase',
  {base: Schema.String}
) {
  override get message() {
    return `The working tree shares no history with ${this.base}, so there is no diff to review.`
  }
}

export class TreeChanged extends Schema.TaggedError<TreeChanged>()(
  'ReviewTarget.TreeChanged',
  {worktree: Schema.String, files: Schema.Array(Schema.String)}
) {
  override get message() {
    return `Tracked files changed in the worktree ${this.worktree}: ${this.files.join(', ')}.`
  }
}
