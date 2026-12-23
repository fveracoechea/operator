import {Effect, Schema} from 'effect'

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
    return `The OpenCode host failed to ${this.operation}: ${this.reason}`
  }
}

export function hostError(operation: string) {
  return (cause: unknown) =>
    new HostFailed({operation, reason: String(cause), cause})
}

export function hostFailed(operation: string) {
  return Effect.mapError(hostError(operation))
}
