import type {Approver} from './schemas.ts'

import {Context, Duration, Effect, Option, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {InvalidSettings} from './errors.ts'
import {Settings} from './schemas.ts'

const SettingsJson = Schema.fromJsonString(Settings)

/**
 * Decodes strictly, so a key that 3.0.0 dropped, such as `exclude`, fails
 * instead of being ignored.
 */
export const decodeSettings = Effect.fn('Review.decodeSettings')(function* (
  text: string
) {
  return yield* Schema.decodeEffect(SettingsJson)(text, {
    onExcessProperty: 'error',
    errors: 'all',
  }).pipe(
    Effect.mapError(
      error =>
        new InvalidSettings({
          message: `.github/agent-review.json is not valid: ${error.message}`,
        })
    )
  )
})

export interface SettingsInput {
  readonly cwd: string
}

/** The file a Consumer Project keeps its code-review settings in. */
export const SETTINGS_FILE = '.github/agent-review.json'

/** A folder with no settings file has no settings, so every key is unset. */
export const readSettings = Effect.fn('Review.settings')(function* (
  input: SettingsInput
) {
  const text = yield* Files.readText(`${input.cwd}/${SETTINGS_FILE}`)
  if (Option.isNone(text)) return {} satisfies Settings
  return yield* decodeSettings(text.value)
})

export interface WithCiInput {
  readonly settings: Settings
  readonly ci: Settings | undefined
}

/**
 * The settings with each one a CI caller set as an input winning over the
 * file, and a warning per input that asks the consumer to move it into the
 * file.
 */
export function withCi(input: WithCiInput) {
  const {settings, ci} = input
  if (ci === undefined) return {settings, warnings: []}
  return {
    settings: {...settings, ...ci},
    warnings: Object.keys(ci).map(
      key =>
        `${key} is set as a CI input, which wins over ${SETTINGS_FILE} at the base. Move it into the file.`
    ),
  }
}

/**
 * How long one gate command may run, as long as the wait for a pull request's
 * checks.
 */
export const GateTimeout = Context.Reference<Duration.Duration>(
  'operator/modules/review/GateTimeout',
  {defaultValue: () => Duration.minutes(20)}
)

/**
 * How the Approval Step is answered, which a first run leaves at `Await` and
 * `--continue` sets.
 */
export const Approval = Context.Reference<Approver>(
  'operator/modules/review/Approval',
  {defaultValue: () => ({_tag: 'Await'})}
)
