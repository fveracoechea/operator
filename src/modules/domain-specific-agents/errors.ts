import {Schema} from 'effect'

export class AgentNotFound extends Schema.TaggedError<AgentNotFound>()(
  'DomainSpecificAgents.AgentNotFound',
  {agent: Schema.String}
) {
  override get message() {
    return `No Domain-specific Agent ${this.agent} was given to DomainSpecificAgents.layer.`
  }
}

export class AgentFileInvalid extends Schema.TaggedError<AgentFileInvalid>()(
  'DomainSpecificAgents.AgentFileInvalid',
  {agent: Schema.String, path: Schema.String, reason: Schema.String}
) {
  override get message() {
    return `The agent file ${this.path} of ${this.agent} is invalid: ${this.reason}`
  }
}
