import type {Request, Response} from '../../src/fixtures/agent-host.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Schema} from 'effect'

import {EffectTest} from '../../src/lib/effect-test.ts'
import {Files} from '../../src/lib/files.ts'
import {GitTest} from '../../src/lib/git-test.ts'
import {OpencodeTest} from '../../src/lib/opencode-test.ts'
import {AgentHost} from '../../src/modules/agent-host/main.ts'
import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {Git} from '../../src/modules/git/main.ts'
import {Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {Workflow} from '../../src/modules/workflow/main.ts'
import {OpinionFixtures} from './opinion-fixtures.ts'

const REPORT = 'architecture_report'

const OPINION =
  'Import from the file that defines the code, not through a barrel'

const layer = Layer.mergeAll(
  Workflow.layer,
  Skills.layer,
  DomainSpecificAgents.layer({agents: Review.agents})
).pipe(Layer.provideMerge(Git.layer))

const encode = Schema.encodeUnknownSync(Schema.fromJsonString(Schema.Unknown))

const BASE = /The base folder `([^`]+)`/u

/**
 * A model that reads the architecture topic from the base worktree's synced
 * skills, then cites the barrel opinion when the change adds the barrel file.
 */
function respond(request: Request): Response {
  if (!request.tools.some(tool => tool.name === REPORT))
    return OpencodeTest.text('title', 'title')
  const seen = encode(request)
  if (seen.includes('call-report')) return OpencodeTest.text('Done.', 'done')
  if (seen.includes('call-read')) {
    const flagged = seen.includes('src/modules/invoices/index.ts')
    const findings = flagged
      ? [
          {
            file: 'src/routes/invoice-reminder.tsx',
            line: 1,
            tier: 'nice-to-have',
            category: 'misplaced-code',
            title: 'Import Invoices from its entry file',
            problem: 'The route imports sendInvoice through a barrel.',
            source: {
              kind: 'opinion',
              file: '.agents/skills/engineering-opinions/architecture.md',
              heading: OPINION,
            },
          },
        ]
      : []
    return OpencodeTest.toolCall('call-report', REPORT, {findings})
  }
  const [, base] = BASE.exec(seen) ?? []
  return OpencodeTest.toolCall('call-read', 'read', {
    path: `${base}/.agents/skills/engineering-opinions/architecture.md`,
  })
}

describe('OpinionFixtures on a real host', () => {
  test("a Reviewer loads the synced skills and reads its opinion's topic from the base worktree under ci", async () =>
    EffectTest.runLive({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.repo([
          "printf 'operator\\n' > README.md",
          'git add -A',
          'git commit -q -m init',
        ])
        const model = yield* OpencodeTest.model({respond})
        const workflow = yield* Workflow
        const run = yield* workflow
          .run({
            definition: OpinionFixtures,
            input: {
              fixtures: ['architecture:flag', 'architecture:pass'],
              mode: {_tag: 'Attempts', count: 2},
            },
          })
          .pipe(
            Effect.map(Workflow.finished),
            Effect.provideService(Workflow.Directory, cwd),
            Effect.provideService(AgentHost.CreateHost, model.create),
            Effect.provideService(AgentHost.Logs, `${cwd}/.operator/sessions`)
          )
        const requests = yield* model.requests
        const primary = requests
          .filter(request => request.tools.some(tool => tool.name === REPORT))
          .map(request => encode(request))
        const read = primary.filter(
          text => text.includes('call-read') && !text.includes('call-report')
        )
        expect(run.result.fixtures.map(({id, hits}) => [id, hits])).toEqual([
          ['architecture:flag', 1],
          ['architecture:pass', 1],
        ])
        expect(primary[0]).toContain(
          "Use when you write or review code against the team's engineering opinions"
        )
        expect(read).toHaveLength(2)
        for (const text of read)
          expect(text).toContain(
            'Evidence: the diff adds an `index.ts` that only re-exports'
          )
        expect(
          yield* Files.glob({cwd: `${cwd}/.operator/sessions`, pattern: '*'})
        ).toHaveLength(2)
      }),
    }))
})
