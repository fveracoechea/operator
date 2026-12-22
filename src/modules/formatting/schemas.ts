import {Schema} from 'effect'

/**
 * A run that was not clean, where `Skipped` means the project has no oxfmt to
 * run and `Failed` means oxfmt refused a file or could not start, each with
 * text for the agent.
 */
export const FormatResult = Schema.TaggedUnion({
  Skipped: {message: Schema.String},
  Failed: {message: Schema.String},
})
export type FormatResult = typeof FormatResult.Type
