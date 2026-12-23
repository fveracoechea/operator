import {BunServices} from '@effect/platform-bun'
import {describe, expect, test} from 'bun:test'
import {Effect, Layer, Logger} from 'effect'
import {Command} from 'effect/cli'
import {TestConsole} from 'effect/testing'

import {EffectTest} from '../lib/effect-test.ts'
import {GitTest} from '../lib/git-test.ts'
import {Adr} from '../modules/adr/main.ts'
import {AgentHost} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {GitHub} from '../modules/github/main.ts'
import {MutationTesting} from '../modules/mutation-testing/main.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Review} from '../modules/review/main.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {AdrReview} from '../workflows/adr-review.ts'
import {CodeReview} from '../workflows/code-review.ts'
import {CommentCleanup} from '../workflows/comment-cleanup.ts'
import {RuleChanges} from '../workflows/rule-changes.ts'
import {adrReview} from './adr-review.ts'
import {workflowRuleChanges} from './lint-rule-changes.ts'
import {workflow} from './workflow.ts'

const host = AgentHost.layerTest(
  Object.fromEntries(
    Review.roster.map(({agent}) => [agent, {report: {findings: []}}])
  )
)

const layer = Layer.mergeAll(
  Layer.mock(Adr, {}),
  Workflow.layerMemory,
  Review.layerNoDeps.pipe(
    Layer.provideMerge(ReviewTarget.layer),
    Layer.provideMerge(CommentSicko.layerNoDeps),
    Layer.provide([
      host,
      Layer.mock(GitHub, {}),
      MutationTesting.layerTest({
        'src/adult.ts': {
          survivors: [
            {
              line: 2,
              mutator: 'ConditionalExpression',
              original: 'age >= 18',
              replacement: 'true',
            },
          ],
          killed: 4,
        },
      }),
    ])
  ),
  DomainSpecificAgents.layer({agents: Review.agents}),
  host,
  Oxlint.layer,
  BunServices.layer
).pipe(Layer.provideMerge(Git.layer))

/** Writes `text` to `path` in a shell script, whatever quotes it holds. */
function write(path: string, text: string) {
  return `cat > ${path} <<'EOF'\n${text}EOF`
}

describe('operator workflow code-review, with mutation testing', () => {
  test('says the draft requests changes for a surviving mutant when no Reviewer found a blocker', async () =>
    EffectTest.run({
      layer,
      effect: Effect.gen(function* () {
        const cwd = yield* GitTest.clone([
          'mkdir -p .github src',
          write(
            '.github/agent-review.json',
            '{"gate": {"commands": ["true"]}, "mutation-testing": true}\n'
          ),
          write('package.json', '{"scripts": {"test": "bun test"}}\n'),
          write('stryker.config.json', '{"timeoutMS": 60000}\n'),
          write('.gitignore', 'node_modules\n'),
          'git add -A',
          'git commit -q -m base',
        ])
        yield* GitTest.shell({
          cwd,
          script: [
            'git switch -q -c feature',
            'mkdir -p src',
            write(
              'src/adult.ts',
              'export function isAdult(age: number) {\n  return age >= 18\n}\n'
            ),
            write(
              'src/adult.test.ts',
              "import {expect, test} from 'bun:test'\nimport {isAdult} from './adult'\ntest('isAdult', () => expect(isAdult(18)).toBe(true))\n"
            ),
          ].join('\n'),
        })
        yield* Command.runWith(
          workflow({
            commentCleanup: CommentCleanup,
            codeReview: CodeReview,
            ruleChanges: workflowRuleChanges(RuleChanges),
            adrReview: adrReview(AdrReview),
          }),
          {version: 'test'}
        )(['code-review', '--run-id', 'r1', '--model-source', 'api-key']).pipe(
          Effect.provideService(Workflow.Directory, cwd),
          Effect.provideService(Logger.LogToStderr, true)
        )
        const [summary] = yield* TestConsole.logLines
        expect(summary).toBe(
          'code-review found 0 blockers and 0 nice to haves from 5 of 5 Reviewers, and 1 mutation survivor, so the draft requests changes.'
        )
      }),
    }))
})
