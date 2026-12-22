import type {OpenCode} from '@opencode/sdk/effect'
import type {Config, Duration, Scope} from 'effect'

import {Context, Effect} from 'effect'

import {PackageRoot} from '../../lib/package-root.ts'
import {loadSdk} from './sdk.ts'

/** Starts an embedded OpenCode host, which a test swaps for one on a fake model. */
export type CreateHostFn = (
  options: OpenCode.CreateOptions
) => Effect.Effect<OpenCode.Interface, Config.ConfigError | Error, Scope.Scope>

export const CreateHost = Context.Reference<CreateHostFn>(
  'jarvis/modules/agent-host/CreateHost',
  {
    defaultValue: () => options =>
      Effect.flatMap(loadSdk, sdk => sdk.OpenCode.create(options)),
  }
)

/**
 * The folders of skills the host loads, jarvis's own by default, since it loads
 * none from the project or the user.
 */
export const Skills = Context.Reference<readonly string[]>(
  'jarvis/modules/agent-host/Skills',
  {
    defaultValue: () => [
      `${PackageRoot.path}/skills/tooling`,
      `${PackageRoot.path}/skills/frontend`,
    ],
  }
)

/**
 * How long Claude Agent may take to check the Claude Code login and list a
 * session's model in its folder.
 */
export const ClaudeAgentReady = Context.Reference<Duration.Input>(
  'jarvis/modules/agent-host/ClaudeAgentReady',
  {defaultValue: () => '2 minutes'}
)

/** How long one session may run before it fails as a timeout. */
export const Timeout = Context.Reference<Duration.Input>(
  'jarvis/modules/agent-host/Timeout',
  {defaultValue: () => '30 minutes'}
)

/** The folder that holds one redacted event log per session. */
export const Logs = Context.Reference<string>(
  'jarvis/modules/agent-host/Logs',
  {
    defaultValue: () => `${process.cwd()}/.jarvis/agent-sessions`,
  }
)
