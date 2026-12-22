import {Schema} from 'effect'

import {DirectiveDrop, FileViolation} from './schemas.ts'

export class NotCommentsOnly extends Schema.TaggedError<NotCommentsOnly>()(
  'CommentSicko.NotCommentsOnly',
  {
    files: Schema.Array(FileViolation),
    directives: Schema.Array(DirectiveDrop),
  }
) {
  override get message() {
    const files = this.files.map(({path, reason}) => `${path} (${reason})`)
    const directives = this.directives.map(
      ({directive, before, after}) => `${directive} ${before} -> ${after}`
    )
    return `The cleanup changed more than comments, so nothing is delivered. ${[...files, ...directives].join(', ')}.`
  }
}

export class FilesChanged extends Schema.TaggedError<FilesChanged>()(
  'CommentSicko.FilesChanged',
  {files: Schema.Array(Schema.String)}
) {
  override get message() {
    return `These files changed since the snapshot, so the patch is not applied: ${this.files.join(', ')}. Apply patch.diff from the run folder by hand.`
  }
}
