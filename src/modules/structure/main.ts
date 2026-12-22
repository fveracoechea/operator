import type {Finding} from '../check/main.ts'
import type {InvalidLayout} from '../oxlint/main.ts'
import type {InvalidSettings} from '../project/main.ts'
import type {ProjectNotFound} from './errors.ts'
import type {StructureCheckInput} from './make.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {Oxlint} from '../oxlint/main.ts'
import {Project} from '../project/main.ts'
import {ShellCommands} from '../shell-commands/main.ts'
import {make} from './make.ts'

export type StructureError = InvalidSettings | InvalidLayout | ProjectNotFound

/**
 * `check` reads `operator.structure` with the flags on top and answers with the
 * findings in file order, or fails when the settings or the Layout do not
 * decode, or the root of a whole-project check is not a folder.
 */
export interface StructureShape {
  readonly check: (
    input: StructureCheckInput
  ) => Effect.Effect<readonly Finding[], StructureError>
}

/**
 * The structure rules oxlint cannot check, because they are about file
 * placement, tool configs, CSS and the module graph: `test-beside-unit`,
 * `test-outside-source-root`, `tool-excludes-claude`, `stylesheet-class-reason`
 * and `test-script-no-roots`, and over the `settings.operator` Layout,
 * `missing-entry`, `missing-entry-test`, `misplaced-file`, `module-cycle` and
 * `module-name`.
 */
export class Structure extends Context.Service<Structure, StructureShape>()(
  'operator/modules/structure/Structure'
) {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide([Project.layer, ShellCommands.layer, Oxlint.layer])
  )
}

export {ProjectNotFound} from './errors.ts'
export type {StructureCheckInput, StructureFlags} from './make.ts'
export {StructureSettings} from './schemas.ts'
