import {Schema} from 'effect'

import {GitHubErrorReason} from './schemas.ts'

export class GitHubError extends Schema.TaggedError<GitHubError>()(
  'GitHub.GitHubError',
  {reason: GitHubErrorReason, request: Schema.String, detail: Schema.String}
) {
  override get message() {
    return `gh ${this.request} failed (${this.reason}): ${this.detail}`
  }
}
