import type {FormatInput} from './make.ts'
import type {FormatResult} from './schemas.ts'
import type {Effect} from 'effect'

import {Context, Layer} from 'effect'

import {make} from './make.ts'

/**
 * `format` runs the formatter once on each file, and returns only the runs that
 * were not clean.
 */
export interface FormattingShape {
  readonly format: (
    input: FormatInput
  ) => Effect.Effect<readonly FormatResult[]>
}

/**
 * The project's Bun formatter or Oxfmt, run from its root so it reads the
 * project's config, with nothing downloaded and no global folder or environment
 * touched.
 */
export class Formatting extends Context.Service<Formatting, FormattingShape>()(
  'operator/modules/formatting/Formatting'
) {
  static readonly layer = Layer.effect(this, make)
}

export type {FormatInput} from './make.ts'
export {FormatResult} from './schemas.ts'
