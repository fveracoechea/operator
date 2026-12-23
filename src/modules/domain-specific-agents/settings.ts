import type {ProfileName} from './schemas.ts'

import {Config, Context} from 'effect'

import {PackageRoot} from '../../lib/package-root.ts'
import {ModelSource} from './schemas.ts'

/**
 * The Profile a Domain-specific Agent joins, `ci` unless an entry chooses, so a
 * host that never sets it fails safe.
 */
export const CurrentProfile = Context.Reference<ProfileName>(
  'operator/modules/domain-specific-agents/Profile',
  {defaultValue: () => 'ci'}
)

/**
 * Who pays for the agents' models, `api-key` unless an entry chooses, so a host
 * that never sets it runs the model its agent file names.
 */
export const CurrentModelSource = Context.Reference<ModelSource>(
  'operator/modules/domain-specific-agents/ModelSource',
  {defaultValue: () => 'api-key'}
)

/**
 * `OPERATOR_MODEL_SOURCE`, which fails on a value that is not a Model Source,
 * so a typo never picks who pays.
 */
export const ModelSourceVariable = Config.Literals(
  ModelSource.literals,
  'OPERATOR_MODEL_SOURCE'
)

/** The folder of agent files, operator's own `opencode/agents/` by default. */
export const Directory = Context.Reference<string>(
  'operator/modules/domain-specific-agents/Directory',
  {defaultValue: () => `${PackageRoot.path}/opencode/agents`}
)
