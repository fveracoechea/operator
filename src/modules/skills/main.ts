import type {InstalledInput} from './make.ts'
import type {OpinionTopic, TopicFile, TopicProblem} from './schemas.ts'
import type {
  AnchorInput,
  ReviewerTextInput,
  TopicFileInput,
} from './topic-files.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {AGENT_DIRECTORIES, make, SYNCED_CATEGORIES} from './make.ts'
import {PackageFolder} from './settings.ts'

export interface SkillsShape {
  readonly synced: Effect.Effect<readonly string[]>
  readonly installed: (input: InstalledInput) => Effect.Effect<boolean>
  readonly opinionTopics: Effect.Effect<readonly OpinionTopic[]>
  readonly topicFile: (input: TopicFileInput) => Effect.Effect<TopicFile>
  readonly opinionProblems: (
    input: TopicFileInput
  ) => Effect.Effect<readonly TopicProblem[]>
  readonly reviewerText: (input: ReviewerTextInput) => Effect.Effect<string>
  readonly anchor: (input: AnchorInput) => Effect.Effect<string>
}

/**
 * Operator's skills, the Agent Directories a project installs them in, and the
 * Topic Files and opinions they hold.
 */
export class Skills extends Context.Service<Skills, SkillsShape>()(
  'operator/modules/skills/Skills'
) {
  static readonly agentDirectories = AGENT_DIRECTORIES
  static readonly syncedCategories = SYNCED_CATEGORIES
  static readonly layer = Layer.effect(this, make)
  static readonly PackageFolder = PackageFolder
}

export type {InstalledInput} from './make.ts'
export {
  EnforcedSection,
  NamedSkill,
  Opinion,
  OpinionTopic,
  TopicFile,
  TopicProblem,
} from './schemas.ts'
export type {
  AnchorInput,
  ReviewerTextInput,
  TopicFileInput,
} from './topic-files.ts'
