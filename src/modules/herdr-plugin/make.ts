import type {HerdrPluginShape} from './main.ts'

import {Cause, Config, Console, Effect, Option, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {PackageRoot} from '../../lib/package-root.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {WorktreePreparation} from '../worktree-preparation/main.ts'
import {HerdrFailed, PluginConflict} from './errors.ts'
import {
  CreatedEvent,
  Linked,
  Manifest,
  PluginList,
  WorktreeCreated,
} from './schemas.ts'

/** `replace` replaces a plugin of the same id that another folder holds. */
export interface LinkInput {
  readonly replace: boolean
}

/** The folder of the manifest that ships with the running release. */
const MANIFEST_FOLDER = `${PackageRoot.path}/src/modules/herdr-plugin`

const EventName = Config.option(Config.String('HERDR_PLUGIN_EVENT'))

const EventJson = Config.option(Config.String('HERDR_PLUGIN_EVENT_JSON'))

const decodeCreated = Schema.decodeEffect(
  Schema.fromJsonString(WorktreeCreated)
)

const decodeList = Schema.decodeEffect(Schema.fromJsonString(PluginList))

const decodeManifest = Schema.decodeUnknownEffect(Manifest)

const isCreatedEvent = Schema.is(CreatedEvent)

function reportNotPrepared(line: string) {
  return Console.error(`operator herdr event: ${line}`)
}

function joinedOrNone(paths: readonly string[]) {
  return paths.length === 0 ? 'none' : paths.join(', ')
}

const herdr = Effect.fnUntraced(function* (args: readonly string[]) {
  if (Bun.which('herdr') === null)
    return yield* new HerdrFailed({args, stderr: 'herdr is not on PATH'})
  const result = yield* Subprocess.run({cmd: ['herdr', ...args]})
  if (result.exitCode !== 0)
    return yield* new HerdrFailed({args, stderr: result.stderr})
  return result.stdout
})

export const make = Effect.gen(function* () {
  const preparation = yield* WorktreePreparation

  const prepare = Effect.fnUntraced(function* (json: string) {
    const created = yield* decodeCreated(json).pipe(Effect.result)
    if (created._tag === 'Failure')
      return yield* reportNotPrepared(
        `HERDR_PLUGIN_EVENT_JSON is not a ${CreatedEvent.literal} event, so nothing was prepared: ${created.failure.message}`
      )
    const {path} = created.success.data.worktree
    return yield* preparation.prepare({worktree: path}).pipe(
      Effect.matchEffect({
        onFailure: error =>
          reportNotPrepared(
            `could not prepare ${error.worktree}: ${error.reason}`
          ),
        onSuccess: prepared =>
          Console.log(
            [
              `operator herdr event: prepared ${prepared.worktree}: copied ${joinedOrNone(prepared.copied)}`,
              `kept ${joinedOrNone(prepared.kept)}`,
              ...(prepared.refused.length === 0
                ? []
                : [`refused ${joinedOrNone(prepared.refused)}`]),
              prepared.installed
                ? 'installed dependencies'
                : 'no bun.lock to install',
            ].join(', ')
          ),
      })
    )
  })

  const event = Effect.gen(function* () {
    const name = yield* EventName
    if (Option.isNone(name))
      return yield* reportNotPrepared(
        'HERDR_PLUGIN_EVENT is not set, so Herdr did not run this as an event hook and nothing was prepared'
      )
    if (!isCreatedEvent(name.value))
      return yield* reportNotPrepared(
        `ignoring ${name.value}, since only ${CreatedEvent.literal} prepares a worktree`
      )
    const json = yield* EventJson
    return yield* prepare(json.pipe(Option.getOrElse(() => '')))
  }).pipe(
    Effect.catchCause(cause =>
      reportNotPrepared(
        `could not prepare the worktree: ${Cause.pretty(cause)}`
      )
    ),
    Effect.withSpan('HerdrPlugin.event')
  )

  const pluginId = Effect.gen(function* () {
    const text = yield* Files.readText(`${MANIFEST_FOLDER}/herdr-plugin.toml`)
    const parsed: unknown = Bun.TOML.parse(
      text.pipe(Option.getOrElse(() => ''))
    )
    const manifest = yield* decodeManifest(parsed)
    return manifest.id
  }).pipe(Effect.orDie)

  const link = Effect.fn('HerdrPlugin.link')(function* (input: LinkInput) {
    const id = yield* pluginId
    const folder = yield* Files.canonical({root: MANIFEST_FOLDER, path: '.'})
    const text = yield* herdr(['plugin', 'list', '--json'])
    const list = yield* decodeList(text).pipe(Effect.orDie)
    const existing = list.result.plugins.find(row => row.plugin_id === id)
    const root =
      existing === undefined
        ? Option.none<string>()
        : yield* Files.canonical({root: existing.plugin_root, path: '.'}).pipe(
            Effect.asSome
          )
    const replaced = Option.filter(root, other => other !== folder)
    if (Option.isSome(replaced) && !input.replace)
      return yield* new PluginConflict({pluginId: id, root: replaced.value})
    yield* herdr(['plugin', 'link', folder])
    return Linked.make({pluginId: id, folder, replaced})
  })

  return {event, link} satisfies HerdrPluginShape
})
