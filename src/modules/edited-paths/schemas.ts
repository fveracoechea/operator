import {Schema} from 'effect'

export const PathArgs = Schema.Struct({path: Schema.String})

export const PatchArgs = Schema.Struct({patchText: Schema.String})

/**
 * The hunks an older `patch` reports it applied, where a move is one `update`
 * of its absolute destination.
 */
export const AppliedHunks = Schema.Struct({
  applied: Schema.Array(
    Schema.Struct({
      type: Schema.Literals(['add', 'update', 'delete']),
      target: Schema.String,
    })
  ),
})
