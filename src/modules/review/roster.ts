import type {AgentReport} from '../domain-specific-agents/main.ts'

import {CommentSicko} from '../comment-sicko/main.ts'
import {OptInReviewer, Reports, ReviewerId, RosterId} from './schemas.ts'

/** A Reviewer and the agent file in `opencode/agents/` that runs it. */
export interface RosterEntry {
  readonly id: ReviewerId
  readonly agent: string
}

const AGENT_OF = {
  'review-correctness': 'correctness-reviewer',
  'review-frontend-quality': 'frontend-quality-reviewer',
  'review-architecture': 'architecture-reviewer',
  'review-performance': 'performance-reviewer',
  'review-accessibility': 'accessibility-reviewer',
  'comment-sicko': CommentSicko.agent.id,
} satisfies Record<RosterId, string>

/** The agent file that runs a Reviewer. */
export function agentOf(id: RosterId) {
  return AGENT_OF[id]
}

/** The five Reviewers every run has, in the order a review body lists them. */
export const ROSTER: readonly RosterEntry[] = ReviewerId.literals.map(id => ({
  id,
  agent: agentOf(id),
}))

/** Comment Sicko, the opt-in Reviewer whose findings never block. */
export const COMMENT_SICKO: OptInReviewer = 'comment-sicko'

/** The categories of Comment Sicko's findings, which key their fingerprints. */
export const COMMENT_CATEGORIES = {
  deletion: 'comment-deletion',
  flag: 'reshape-flag',
} as const

/** A Reviewer a Consumer Project opts into, which never blocks a review. */
export function isOptIn(id: RosterId) {
  return OptInReviewer.literals.some(optIn => optIn === id)
}

/**
 * Where a Reviewer sorts in a review body: the five first, then the opt-in
 * ones.
 */
export function rankOf(id: RosterId) {
  return RosterId.literals.indexOf(id)
}

/** Each Reviewer's session time, as long as today's Reviewer jobs may run. */
export const REVIEWER_TIMEOUT = '15 minutes'

/**
 * The agent and report Schema pairs of the five, which an entry passes to its
 * agents Layer beside `CommentSicko.agent`.
 */
export const AGENTS: readonly AgentReport[] = ROSTER.map(({id, agent}) => ({
  id: agent,
  report: Reports[id],
}))
