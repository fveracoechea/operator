import {Effect, Option} from 'effect'
import {Command, Flag} from 'effect/cli'

import {Files} from '../lib/files.ts'
import {Oxlint, OxlintVersion} from '../modules/oxlint/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'

/**
 * `operator lint-drift`: an unreviewed oxlint bump fails, and a stale one
 * warns.
 */
export const lintDrift = Command.make(
  'lint-drift',
  {
    project: Flag.String('project').pipe(
      Flag.withDescription('The project root, holding bun.lock'),
      Flag.withDefault('.')
    ),
    minorThreshold: Flag.Int('minor-threshold').pipe(
      Flag.filter(
        threshold => threshold > 0,
        threshold => `Expected a positive number of minors, got ${threshold}`
      ),
      Flag.withDescription(
        'Minor versions the registry may be ahead before this warns'
      ),
      Flag.withDefault(5)
    ),
    latest: Flag.String('latest').pipe(
      Flag.withSchema(OxlintVersion),
      Flag.withDescription(
        'Compare against this version instead of asking the registry'
      ),
      Flag.optional
    ),
  },
  config =>
    Effect.gen(function* () {
      const oxlint = yield* Oxlint
      yield* oxlint.drift({
        root: ProjectRoot.make(
          Files.resolve({root: process.cwd(), path: config.project})
        ),
        minorThreshold: config.minorThreshold,
        latest: Option.getOrUndefined(config.latest),
      })
    })
).pipe(
  Command.withDescription(
    'Fail on an unreviewed oxlint bump, and warn when oxlint is falling behind'
  )
)
