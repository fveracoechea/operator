import {Schema} from 'effect'

export class GitFailed extends Schema.TaggedError<GitFailed>()(
  'Git.GitFailed',
  {
    args: Schema.Array(Schema.String),
    stderr: Schema.String,
  }
) {}
