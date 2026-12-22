import {Schema} from 'effect'

const ToolInput = Schema.Struct({
  command: Schema.optionalKey(Schema.String),
  file_path: Schema.optionalKey(Schema.String),
  notebook_path: Schema.optionalKey(Schema.String),
  skill: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
})

/**
 * The keys of a Claude Code hook event that a Hook reads, where every other key
 * is dropped.
 */
export const HookEvent = Schema.Struct({
  hook_event_name: Schema.optionalKey(Schema.String),
  tool_name: Schema.optionalKey(Schema.String),
  session_id: Schema.optionalKey(Schema.String),
  tool_input: Schema.optionalKey(ToolInput),
})
export type HookEvent = typeof HookEvent.Type

/**
 * A PreToolUse Hook denies, and a PostToolUse Hook can only tell the agent
 * something.
 */
export const Decision = Schema.TaggedUnion({
  Deny: {reason: Schema.String},
  Context: {context: Schema.String},
})
export type Decision = typeof Decision.Type

const DenyOutput = Schema.Struct({
  hookEventName: Schema.Literal('PreToolUse'),
  permissionDecision: Schema.Literal('deny'),
  permissionDecisionReason: Schema.String,
})

const ContextOutput = Schema.Struct({
  hookEventName: Schema.Literal('PostToolUse'),
  additionalContext: Schema.String,
})

/**
 * The one line a Hook prints on stdout, which Claude Code reads as its
 * decision.
 */
export const HookOutput = Schema.Struct({
  hookSpecificOutput: Schema.Union([DenyOutput, ContextOutput]),
})
export type HookOutput = typeof HookOutput.Type

export const HookEventName = Schema.Literals([
  'PreToolUse',
  'PostToolUse',
  'SessionEnd',
])
export type HookEventName = typeof HookEventName.Type
