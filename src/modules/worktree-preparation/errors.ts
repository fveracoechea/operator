import {Schema} from 'effect'

/** Why a worktree was left as git made it, or only partly prepared. */
export class PreparationFailed extends Schema.TaggedError<PreparationFailed>()(
  'WorktreePreparation.PreparationFailed',
  {worktree: Schema.String, reason: Schema.String}
) {
  override get message() {
    return `Could not prepare ${this.worktree}: ${this.reason}`
  }
}
