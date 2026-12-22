import {Schema} from 'effect'

/**
 * One break of a check rule, named for the file and the rule, and saying how to
 * fix it, which every adapter prints as the same text.
 */
export const Finding = Schema.Struct({
  file: Schema.String,
  line: Schema.optionalKey(Schema.Int),
  rule: Schema.String,
  message: Schema.String,
})
export type Finding = typeof Finding.Type
