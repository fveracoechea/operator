import {Schema} from 'effect'

/** Why a Domain-specific Agent's session gave no report a Step can record. */
export const StepIncompleteReason = Schema.Literals([
  'no-report',
  'steps-exhausted',
  'timeout',
  'tree-changed',
])
export type StepIncompleteReason = typeof StepIncompleteReason.Type
