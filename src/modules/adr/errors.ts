import {Schema} from 'effect'
import {CliError} from 'effect/cli'

import {ProfileName} from '../domain-specific-agents/main.ts'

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
