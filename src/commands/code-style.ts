import {Effect, Option} from 'effect'
import {Command, Flag} from 'effect/cli'

import {Files} from '../lib/files.ts'
import {Check} from '../modules/check/main.ts'
import {CodeStyle} from '../modules/code-style/main.ts'
import {ProjectRoot} from '../modules/project/main.ts'

/**
 * `operator code-style`: the findings of a project's Code Style router and
 * topics.
 */
export const codeStyle = Command.make(
  'code-style',
  {
    project: Flag.String('project').pipe(
      Flag.withDescription('The project root, holding package.json'),
      Flag.withDefault('.')
    ),
    router: Flag.String('router').pipe(
      Flag.withDescription(
        'The Code Style router. Default: operator.codeStyle.router, else CODE_STYLE.md'
      ),
      Flag.optional
    ),
    topics: Flag.String('topics').pipe(
      Flag.withDescription(
        'The folder of topic files. Default: operator.codeStyle.topics, else docs/code-style'
      ),
      Flag.optional
    ),
    ignore: Flag.String('ignore').pipe(
      Flag.withDescription(
        'Comma-separated operator skills the router need not link. Default: operator.codeStyle.ignore, else none'
      ),
      Flag.optional
    ),
  },
  config =>
    Effect.gen(function* () {
      const codeStyles = yield* CodeStyle
      const root = ProjectRoot.make(
        Files.resolve({root: process.cwd(), path: config.project})
      )
      const findings = yield* codeStyles.check({
        root,
        flags: {
          router: Option.getOrUndefined(config.router),
          topics: Option.getOrUndefined(config.topics),
          ignore: config.ignore.pipe(
            Option.map(names => names.split(',').map(name => name.trim())),
            Option.getOrUndefined
          ),
        },
      })
      yield* Check.conclude({check: 'code-style', findings})
    })
).pipe(
  Command.withDescription(
    'Fail on a Code Style router over budget, a skill it does not link, or an Enforced by section with no rule on'
  )
)
