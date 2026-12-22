import {Schema} from 'effect'

/**
 * A skill a document names, as `/<name>` in backticks or as a path into an
 * Agent Directory.
 */
export const NamedSkill = Schema.Struct({name: Schema.String, line: Schema.Int})
export type NamedSkill = typeof NamedSkill.Type

/**
 * A heading marked `Enforced by: <rule>`, with its non-blank lines up to the
 * next heading of its level.
 */
export const EnforcedSection = Schema.Struct({
  rule: Schema.String,
  line: Schema.Int,
  body: Schema.Array(Schema.String),
})
export type EnforcedSection = typeof EnforcedSection.Type

/**
 * A `##` heading of an opinion topic, with the anchor that a finding and the
 * ledger cite.
 */
export const Opinion = Schema.Struct({
  heading: Schema.String,
  anchor: Schema.String,
  line: Schema.Int,
  strength: Schema.optionalKey(Schema.Literals(['principle', 'opinion'])),
  enforcedBy: Schema.optionalKey(Schema.String),
})
export type Opinion = typeof Opinion.Type

export const TopicFile = Schema.Struct({
  namedSkills: Schema.Array(NamedSkill),
  enforcedSections: Schema.Array(EnforcedSection),
  opinions: Schema.Array(Opinion),
})
export type TopicFile = typeof TopicFile.Type

export const TopicProblem = Schema.Struct({
  line: Schema.Int,
  message: Schema.String,
})
export type TopicProblem = typeof TopicProblem.Type

/** One topic of the engineering opinions skill, by its name without `.md`. */
export const OpinionTopic = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  text: Schema.String,
})
export type OpinionTopic = typeof OpinionTopic.Type
