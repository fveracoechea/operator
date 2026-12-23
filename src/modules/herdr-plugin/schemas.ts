import {Schema} from 'effect'

/** The one Herdr event this plugin prepares a worktree on. */
export const CreatedEvent = Schema.Literal('worktree.created')

/** The one field of a `worktree.created` event this plugin reads. */
export const WorktreeCreated = Schema.Struct({
  data: Schema.Struct({worktree: Schema.Struct({path: Schema.String})}),
})

/** What `herdr plugin list --json` says of each plugin, as far as linking needs. */
export const PluginList = Schema.Struct({
  result: Schema.Struct({
    plugins: Schema.Array(
      Schema.Struct({plugin_id: Schema.String, plugin_root: Schema.String})
    ),
  }),
})

export const Manifest = Schema.Struct({id: Schema.String})

/**
 * A link of the shipped manifest, with the folder it came from and, when it
 * replaced one, the folder Herdr linked the plugin from before.
 */
export const Linked = Schema.Struct({
  pluginId: Schema.String,
  folder: Schema.String,
  replaced: Schema.Option(Schema.String),
})
export type Linked = typeof Linked.Type
