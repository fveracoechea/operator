import {Schema} from 'effect'

import {SCRATCH, ci, local} from './profiles.ts'

export const PermissionEffect = Schema.Literals(['allow', 'deny', 'ask'])
export type PermissionEffect = typeof PermissionEffect.Type

/**
 * OpenCode's agent `permission` map: an action's effect, or its effect per
 * resource pattern, where the last match wins.
 */
export const Permission = Schema.Record(
  Schema.String,
  Schema.Union([
    PermissionEffect,
    Schema.Record(Schema.String, PermissionEffect),
  ])
)
export type Permission = typeof Permission.Type

export const ProfileName = Schema.Literals(['ci', 'local'])
export type ProfileName = typeof ProfileName.Type

/**
 * Who pays for an agent's model: `api-key` runs the model its agent file names
 * on `ANTHROPIC_API_KEY`, and `subscription` runs the same Claude family
 * through OpenCode's Claude Agent provider on the developer's Claude Code
 * login.
 */
export const ModelSource = Schema.Literals(['api-key', 'subscription'])
export type ModelSource = typeof ModelSource.Type

/**
 * The tool rights a Domain-specific Agent runs with, and the prompt section
 * that tells it so.
 */
export class Profile extends Schema.Class<
  Profile,
  {readonly brand: unique symbol}
>('DomainSpecificAgents.Profile')({
  name: ProfileName,
  permission: Permission,
  prompt: Schema.String,
}) {
  static readonly ci = new Profile(ci)
  static readonly local = new Profile(local)
  static readonly scratch = SCRATCH
}

/** `provider/model#variant`, as an agent file names its model. */
export const ModelName = Schema.String.check(
  Schema.isPattern(/^[^/#\s]+\/[^#\s]+(?:#[^#\s]+)?$/u)
)

/** A tool name the model calls, such as `comment_sicko_report`. */
export const ToolName = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]*$/u)
)

/** The front matter of an agent file in `opencode/agents/`. */
export const AgentFrontMatter = Schema.Struct({
  description: Schema.String,
  mode: Schema.Literal('all'),
  model: ModelName,
  report: ToolName,
  skills: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  steps: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).pipe(
    Schema.optionalKey
  ),
  permission: Permission.pipe(Schema.optionalKey),
})
export type AgentFrontMatter = typeof AgentFrontMatter.Type

/**
 * What a Domain-specific Agent Step's record key holds of its agent, so a
 * changed agent or Profile runs again.
 */
export const AgentKey = Schema.Struct({
  agent: Schema.String,
  profile: ProfileName,
  version: Schema.String,
})
export type AgentKey = typeof AgentKey.Type
