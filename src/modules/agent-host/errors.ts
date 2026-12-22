import {Schema} from 'effect'

import {StepIncompleteReason} from './schemas.ts'

export class StepIncomplete extends Schema.TaggedError<StepIncomplete>()(
  'AgentHost.StepIncomplete',
  {
    agent: Schema.String,
    sessionID: Schema.String,
    reason: StepIncompleteReason,
  }
) {
  override get message() {
    return `${this.agent} ended session ${this.sessionID} without a valid report: ${this.reason}.`
  }
}

export class HostFailed extends Schema.TaggedError<HostFailed>()(
  'AgentHost.HostFailed',
  {
    operation: Schema.String,
    reason: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  }
) {
  override get message() {
    return `The embedded OpenCode host failed to ${this.operation}: ${this.reason}`
  }
}
