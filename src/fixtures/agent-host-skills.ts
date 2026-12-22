import {BunRuntime} from '@effect/platform-bun'
import {Console, Effect, Layer, Schema} from 'effect'

import {OpencodeTest} from '../lib/opencode-test.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'

const Report = Schema.Struct({verdict: Schema.Literals(['pass', 'fail'])})

const [agents = '', skills = '', cwd = ''] = Bun.argv.slice(2)

const SKILL_ID = /<id>([^<]+)<\/id>/gu

const SkillIds = Schema.String.pipe(Schema.Array, Schema.fromJsonString)

/**
 * Runs the `reviewer` agent once on the fake model and prints the skill ids the
 * model was offered, so a test can run the host under a `HOME` of its own.
 */
const program = Effect.gen(function* () {
  let reported = false
  const model = yield* OpencodeTest.model({
    respond: () => {
      if (reported) return OpencodeTest.text('Done.', 'done')
      reported = true
      return OpencodeTest.toolCall('call-1', 'reviewer_report', {
        verdict: 'pass',
      })
    },
  })
  const host = yield* AgentHost
  yield* host
    .run({agent: 'reviewer', report: Report, cwd, prompt: 'Review a.ts.'})
    .pipe(
      Effect.provideService(AgentHost.CreateHost, model.create),
      Effect.provideService(AgentHost.Skills, [skills]),
      Effect.provideService(AgentHost.Logs, `${cwd}/.operator/agent-sessions`),
      Effect.provideService(DomainSpecificAgents.Directory, agents)
    )
  const requests = yield* model.requests
  const text = requests
    .flatMap(request => request.system.map(part => part.text))
    .join('\n')
  const ids = [
    ...new Set([...text.matchAll(SKILL_ID)].map(([, id]) => id ?? '')),
  ]
  const printed = yield* Schema.encodeEffect(SkillIds)(ids)
  yield* Console.log(printed)
})

program.pipe(
  Effect.scoped,
  Effect.provide(
    AgentHost.layer.pipe(
      Layer.provide(
        DomainSpecificAgents.layer({agents: [{id: 'reviewer', report: Report}]})
      )
    )
  ),
  BunRuntime.runMain
)
