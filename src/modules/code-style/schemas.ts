import {Effect, Schema} from 'effect'

import {ProjectPath} from '../project/main.ts'

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0))

/**
 * What a project may change, read from `operator.codeStyle` in its
 * `package.json`.
 */
export const CodeStyleSettings = Schema.Struct({
  router: ProjectPath.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('CODE_STYLE.md'))
  ),
  topics: ProjectPath.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('docs/code-style'))
  ),
  ignore: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  maxLines: PositiveInt.pipe(Schema.withDecodingDefaultKey(Effect.succeed(80))),
  maxLineLength: PositiveInt.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(160))
  ),
})
export type CodeStyleSettings = typeof CodeStyleSettings.Type
