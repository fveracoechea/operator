import {Effect, Option} from 'effect'
import {Command, Flag} from 'effect/cli'

import {Files} from '../lib/files.ts'
import {Check} from '../modules/check/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'
import {Structure} from '../modules/structure/main.ts'

/** `operator structure`: the structure findings of a whole project. */
export const structure = Command.make(
  'structure',
  {
    project: Flag.String('project').pipe(
      Flag.withDescription('The project root, holding package.json'),
      Flag.withDefault('.')
    ),
    exempt: Flag.String('exempt').pipe(
      Flag.withDescription(
        'Comma-separated globs of tests with no single unit. Default: operator.structure.exempt, else none'
      ),
      Flag.optional
    ),
    sourceRoot: Flag.String('source-root').pipe(
      Flag.withDescription(
        'The folder no test may sit in directly. Default: operator.structure.sourceRoot, else src'
      ),
      Flag.optional
    ),
    stylesheet: Flag.String('stylesheet').pipe(
      Flag.withDescription(
        "The app's stylesheet. Default: operator.structure.stylesheet, else src/styles.css"
      ),
      Flag.optional
    ),
  },
  config =>
    Effect.gen(function* () {
      const structures = yield* Structure
      const root = ProjectRoot.make(
        Files.resolve({root: process.cwd(), path: config.project})
      )
      const findings = yield* structures.check({
        root,
        flags: {
          exempt: config.exempt.pipe(
            Option.map(globs => globs.split(',').map(glob => glob.trim())),
            Option.getOrUndefined
          ),
          sourceRoot: Option.getOrUndefined(config.sourceRoot),
          stylesheet: Option.getOrUndefined(config.stylesheet),
        },
      })
      yield* Check.conclude({check: 'structure', findings})
    })
).pipe(
  Command.withDescription(
    'Fail on a test with no unit beside it, a tool that walks .claude/, a bare stylesheet class with no reason, or a module layout that breaks settings.operator'
  )
)
