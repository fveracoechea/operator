import {Schema} from 'effect'
import {CliError} from 'effect/cli'

export class HerdrFailed extends Schema.TaggedError<HerdrFailed>()(
  'HerdrPlugin.HerdrFailed',
  {args: Schema.Array(Schema.String), stderr: Schema.String}
) {
  override get message() {
    return `herdr ${this.args.join(' ')} failed: ${this.stderr.trim()}`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}

/** Another folder already holds the plugin id, so linking would replace it. */
export class PluginConflict extends Schema.TaggedError<PluginConflict>()(
  'HerdrPlugin.PluginConflict',
  {pluginId: Schema.String, root: Schema.String}
) {
  override get message() {
    return `Herdr already links plugin ${this.pluginId} from ${this.root}, so it was left in place. Rerun with --replace to link this release's manifest instead, or run herdr plugin unlink ${this.pluginId} first.`
  }

  get [CliError.userMessage]() {
    return this.message
  }
}
