import type {HostFailed, StepIncomplete} from '../agent-host/main.ts'
import type {
  AgentFileInvalid,
  AgentNotFound,
  AgentReport,
} from '../domain-specific-agents/main.ts'
import type {GitFailed} from '../git/main.ts'
import type {FilesChanged, NotCommentsOnly} from './errors.ts'
import type {
  ApplyInput,
  CountInput,
  DeliverInput,
  GoneInput,
  JudgeInput,
  ScopeInput,
  Suggested,
  VerifyInput,
} from './make.ts'
import type {Applied, CommentCount, Scope, Verified} from './schemas.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {AgentHost} from '../agent-host/main.ts'
import {Git} from '../git/main.ts'
import {AGENT} from './agent.ts'
import {flagsMarkdown} from './flags-markdown.ts'
import {make} from './make.ts'
import {Judged} from './schemas.ts'
import {batchesOf, scopeOf} from './scope.ts'

export interface CommentSickoShape {
  readonly count: (input: CountInput) => Effect.Effect<CommentCount, GitFailed>
  readonly scope: (input: ScopeInput) => Effect.Effect<Scope, GitFailed>
  readonly judge: (
    input: JudgeInput
  ) => Effect.Effect<
    Judged,
    StepIncomplete | HostFailed | AgentNotFound | AgentFileInvalid | GitFailed
  >
  readonly apply: (input: ApplyInput) => Effect.Effect<Applied, GitFailed>
  readonly verify: (
    input: VerifyInput
  ) => Effect.Effect<Verified, GitFailed | NotCommentsOnly>
  readonly patch: (input: DeliverInput) => Effect.Effect<string, GitFailed>
  readonly deliver: (
    input: DeliverInput
  ) => Effect.Effect<readonly string[], GitFailed | FilesChanged>
  readonly suggest: (input: ApplyInput) => Effect.Effect<Suggested, GitFailed>
  readonly gone: (input: GoneInput) => Effect.Effect<boolean, GitFailed>
}

/**
 * Comment Sicko, the Domain-specific Agent that judges which comments to
 * delete, and the deterministic Steps around it: scope, count, apply, verify,
 * deliver, and as a Reviewer the suggestions it posts and whether a comment is
 * gone at a commit.
 */
export class CommentSicko extends Context.Service<
  CommentSicko,
  CommentSickoShape
>()('operator/modules/comment-sicko/CommentSicko') {
  static readonly layerNoDeps = Layer.effect(this, make)
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([Git.layer, AgentHost.layer])
  )
  static readonly agent: AgentReport = {id: AGENT, report: Judged}
  static readonly batches = batchesOf
  static readonly scopeOf = scopeOf
  static readonly flagsMarkdown = flagsMarkdown
}

export {FilesChanged, NotCommentsOnly} from './errors.ts'
export type {
  ApplyInput,
  CountInput,
  DeliverInput,
  GoneInput,
  JudgeInput,
  ScopeInput,
  Suggested,
  VerifyInput,
} from './make.ts'
export type {AnchoredFlag} from './flag-anchors.ts'
export type {Cut} from './place-deletions.ts'
export {
  Applied,
  CommentCount,
  Deletion,
  FileComments,
  Judged,
  Keep,
  KeepClause,
  ReshapeFlag,
  ReshapeKind,
  Scope,
  Skip,
  SkipReason,
  Verified,
} from './schemas.ts'
