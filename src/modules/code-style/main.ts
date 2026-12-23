import type {Finding} from '../check/main.ts'
import type {InvalidSettings} from '../project/main.ts'
import type {CodeStyleCheckInput} from './make.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {Oxlint} from '../oxlint/main.ts'
import {Project} from '../project/main.ts'
import {Skills} from '../skills/main.ts'
import {make} from './make.ts'

/**
 * `check` reads `operator.codeStyle` with the flags on top and answers with the
 * findings in file order, or fails when the settings do not decode.
 */
export interface CodeStyleShape {
  readonly check: (
    input: CodeStyleCheckInput
  ) => Effect.Effect<readonly Finding[], InvalidSettings>
}

/**
 * The checks that keep a project's Code Style router small and linked:
 * `router-exists`, `router-line-budget`, `router-line-length`, `skill-exists`,
 * `skill-linked`, `enforced-by-rule` and `enforced-by-prose`.
 */
export class CodeStyle extends Context.Service<CodeStyle, CodeStyleShape>()(
  'operator/modules/code-style/CodeStyle'
) {
  static readonly layer = Layer.effect(this, make).pipe(
    Layer.provide([Project.layer, Skills.layer, Oxlint.layer])
  )
}

export type {CodeStyleCheckInput, CodeStyleFlags} from './make.ts'
export {CodeStyleSettings} from './schemas.ts'
