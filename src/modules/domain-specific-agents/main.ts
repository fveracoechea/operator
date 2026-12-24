import type {OpenCodeServiceUnavailable} from '../../lib/opencode-service.ts'
import type {AgentFileInvalid, AgentNotFound} from './errors.ts'
import type {
  AgentDefinition,
  JoinedAgent,
  JoinInput,
  LayerInput,
} from './make.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {CLAUDE_AGENT, make} from './make.ts'
import {
  CurrentModelSource,
  CurrentProfile,
  Directory,
  ModelSourceVariable,
} from './settings.ts'

export interface DomainSpecificAgentsShape {
  readonly list: Effect.Effect<readonly AgentDefinition[], AgentFileInvalid>
  readonly join: (
    input: JoinInput
  ) => Effect.Effect<
    JoinedAgent,
    AgentNotFound | AgentFileInvalid | OpenCodeServiceUnavailable
  >
}

/**
 * The Domain-specific Agents an entry passes in with their report Schemas, read
 * from their agent files and joined with the current Profile.
 */
export class DomainSpecificAgents extends Context.Service<
  DomainSpecificAgents,
  DomainSpecificAgentsShape
>()('operator/modules/domain-specific-agents/DomainSpecificAgents') {
  static readonly layer = (input: LayerInput) => Layer.effect(this, make(input))
  static readonly Profile = CurrentProfile
  static readonly ModelSource = CurrentModelSource
  static readonly modelSourceVariable = ModelSourceVariable
  static readonly claudeAgent = CLAUDE_AGENT
  static readonly Directory = Directory
}

export {AgentFileInvalid, AgentNotFound} from './errors.ts'
export type {
  AgentDefinition,
  AgentReport,
  JoinInput,
  JoinedAgent,
  LayerInput,
  ModelRef,
  PermissionRule,
  ReportSchema,
  ReportTool,
} from './make.ts'
export {
  AgentKey,
  ModelSource,
  Permission,
  PermissionEffect,
  Profile,
  ProfileName,
} from './schemas.ts'
