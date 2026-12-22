import type {
  AgentFileInvalid,
  AgentNotFound,
  ReportSchema,
} from '../domain-specific-agents/main.ts'
import type {GitFailed} from '../git/main.ts'
import type {HostFailed, StepIncomplete} from './errors.ts'
import type {TestReports} from './make-test.ts'
import type {RunInput} from './make.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {Git} from '../git/main.ts'
import {Environment} from './environment.ts'
import {makeTest} from './make-test.ts'
import {make} from './make.ts'
import {
  ClaudeAgentReady,
  CreateHost,
  Logs,
  Skills,
  Timeout,
} from './settings.ts'
import {StopTimeout} from './stop-timeout.ts'

export interface AgentHostShape {
  readonly run: <S extends ReportSchema>(
    input: RunInput<S>
  ) => Effect.Effect<
    S['Type'],
    StepIncomplete | HostFailed | AgentNotFound | AgentFileInvalid | GitFailed
  >
}

/**
 * Runs one Domain-specific Agent session per call on an embedded OpenCode host
 * that loads no project or user configuration, and returns its decoded report.
 */
export class AgentHost extends Context.Service<AgentHost, AgentHostShape>()(
  'operator/modules/agent-host/AgentHost'
) {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(Layer.provide(Git.layer))
  static readonly layerTest = (reports: TestReports) =>
    Layer.effect(this, makeTest(reports))
  static readonly CreateHost = CreateHost
  static readonly Skills = Skills
  static readonly Timeout = Timeout
  static readonly ClaudeAgentReady = ClaudeAgentReady
  static readonly StopTimeout = StopTimeout
  static readonly Logs = Logs
  static readonly secrets = Environment.secrets
}

export {HostFailed, StepIncomplete} from './errors.ts'
export type {TestReports} from './make-test.ts'
export type {RunInput} from './make.ts'
export type {CreateHostFn} from './settings.ts'
export {StepIncompleteReason} from './schemas.ts'
