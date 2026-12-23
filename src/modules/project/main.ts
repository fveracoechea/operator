import type {ConfigUnreadable, InvalidSettings} from './errors.ts'
import type {SettingsInput, SettingsSchema} from './settings.ts'
import type {TestScripts} from './tests.ts'
import type {ToolConfigInput} from './tool-config.ts'
import type {Option} from 'effect'

import {Context, Effect, Layer} from 'effect'

import {EffectOperations} from '../../lib/effect-operations.ts'
import {Settings} from './settings.ts'
import {Tests} from './tests.ts'
import {ToolConfig} from './tool-config.ts'

export interface ProjectShape {
  readonly settings: <S extends SettingsSchema>(
    input: SettingsInput<S>
  ) => Effect.Effect<S['Type'], InvalidSettings, S['DecodingServices']>
  readonly toolConfig: (
    input: ToolConfigInput
  ) => Effect.Effect<unknown, ConfigUnreadable>
  readonly testScripts: (
    root: string
  ) => Effect.Effect<Option.Option<TestScripts>>
  readonly unitsOfTest: (test: string) => Effect.Effect<readonly string[]>
}

/**
 * A Consumer Project: its root, its `operator` settings, its tool configs and
 * its tests.
 */
export class Project extends Context.Service<Project, ProjectShape>()(
  'operator/modules/project/Project'
) {
  static readonly layer = Layer.effect(
    this,
    EffectOperations.provide(Tests).pipe(
      Effect.map((tests): ProjectShape => ({
        ...Settings,
        ...ToolConfig,
        ...tests,
      }))
    )
  )
}

export {ConfigUnreadable, InvalidSettings} from './errors.ts'
export {ProjectPath, ProjectRoot} from './schemas.ts'
export type {SettingsFlags, SettingsInput, SettingsSchema} from './settings.ts'
export type {TestScripts} from './tests.ts'
export type {ToolConfigInput} from './tool-config.ts'
