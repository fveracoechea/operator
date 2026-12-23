import {Effect, Schema} from 'effect'

import {ProjectPath} from '../project/main.ts'

const RULES = [
  'test-beside-unit',
  'test-outside-source-root',
  'tool-excludes-claude',
  'stylesheet-class-reason',
  'test-script-no-roots',
  'missing-entry',
  'missing-entry-test',
  'misplaced-file',
  'module-cycle',
  'module-name',
] as const

/**
 * What a project may change, read from `operator.structure` in its
 * `package.json`.
 */
export const StructureSettings = Schema.Struct({
  exempt: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  sourceRoot: ProjectPath.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('src'))
  ),
  stylesheet: ProjectPath.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('src/styles.css'))
  ),
  off: Schema.Array(Schema.Literals(RULES)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
})
export type StructureSettings = typeof StructureSettings.Type
