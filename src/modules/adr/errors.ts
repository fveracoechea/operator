import {Schema} from 'effect'
import {CliError} from 'effect/cli'

import {ProfileName} from '../domain-specific-agents/main.ts'

export class GuidanceUnavailable extends Schema.TaggedError<GuidanceUnavailable>()(
  'Adr.GuidanceUnavailable',
  {path: Schema.String}
) {
  override get message() {
    return `Trusted ADR review guidance is unavailable at ${this.path}. Reinstall the pinned Operator release or restore the file in your trusted Operator checkout, then rerun the review.`
  }
}

export class PublishNeedsCi extends Schema.TaggedError<PublishNeedsCi>()(
  'Adr.PublishNeedsCi',
  {profile: ProfileName}
) {
  override get message() {
    return `publish posts the ADR review to a pull request, which only a CI run does, so it needs --profile ci, not ${this.profile}. Leave publish out of the input of a local run.`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}
