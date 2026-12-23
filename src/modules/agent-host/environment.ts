import {Effect} from 'effect'

import {Redact} from '../../lib/redact.ts'

/**
 * OpenCode reads the home whose `.agents/skills` it loads from this variable,
 * which no config option turns off.
 */
const TEST_HOME = 'OPENCODE_TEST_HOME'

/**
 * The process environment the embedded host shares with operator: the home
 * OpenCode loads user files from, and the secrets a session log must not keep.
 */
export const Environment = {
  ownHome: Effect.fnUntraced(function* (home: string) {
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const previous = Bun.env[TEST_HOME]
        Bun.env[TEST_HOME] = home
        return previous
      }),
      previous =>
        Effect.sync(() => {
          if (previous === undefined) delete Bun.env[TEST_HOME]
          else Bun.env[TEST_HOME] = previous
        })
    )
  }),
  secrets: Effect.sync(() => Redact.secrets(Bun.env)),
}
