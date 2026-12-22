import {Console, Effect, Option} from 'effect'
import {Command, Flag} from 'effect/cli'

import {HerdrPlugin} from '../modules/herdr-plugin/main.ts'

const event = Command.make('event', {}, () =>
  Effect.gen(function* () {
    const plugin = yield* HerdrPlugin
    yield* plugin.event
  })
).pipe(
  Command.withDescription(
    'Run the Herdr event hook: prepare the worktree a worktree.created names, and always exit 0'
  )
)

const link = Command.make(
  'link',
  {
    replace: Flag.Boolean('replace').pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        'Replace a plugin of the same id that Herdr links from another folder'
      )
    ),
  },
  config =>
    Effect.gen(function* () {
      const plugin = yield* HerdrPlugin
      const linked = yield* plugin.link({replace: config.replace})
      yield* Console.log(
        `Linked Herdr plugin ${linked.pluginId} from ${linked.folder}${Option.match(
          linked.replaced,
          {
            onNone: () => '',
            onSome: root => `, in place of the one from ${root}`,
          }
        )}`
      )
    })
).pipe(
  Command.withDescription(
    'Link the Herdr plugin manifest that ships with this release, through herdr plugin link'
  )
)

/**
 * `operator herdr`: the Herdr plugin's event hook, and the link that installs
 * the plugin.
 */
export const herdr = Command.make('herdr').pipe(
  Command.withDescription('Prepare new Herdr worktrees through a Herdr plugin'),
  Command.withSubcommands([event, link])
)
