import type {RunInput} from '../modules/agent-host/main.ts'
import type {Judged} from '../modules/comment-sicko/main.ts'
import type {ReportSchema} from '../modules/domain-specific-agents/main.ts'
import type {Effect as EffectType} from 'effect'

import {Effect, Layer, Schema} from 'effect'

import {GitTest} from '../lib/git-test.ts'
import {AgentHost, StepIncomplete} from '../modules/agent-host/main.ts'
import {CommentSicko} from '../modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from '../modules/domain-specific-agents/main.ts'
import {Git} from '../modules/git/main.ts'
import {ReviewTarget} from '../modules/review-target/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/** What the fake Comment Sicko answers for one session, or none for no report. */
export type Answer = (input: RunInput<ReportSchema>) => Judged | undefined

/** A committed repo with a commented `a.ts` and a plain `b.ts`. */
export const repo = Effect.fn('CommentCleanupFixture.repo')(function* () {
  return yield* GitTest.repo([
    "printf '// one\\n// two\\nconst a = 1\\n' > a.ts",
    "printf 'const b = 1\\n' > b.ts",
    'git add -A',
    'git commit -q -m init',
  ])
})

function decoded<S extends ReportSchema>(
  input: RunInput<S>,
  answer: Judged | undefined
): EffectType.Effect<S['Type'], StepIncomplete> {
  if (answer === undefined)
    return Effect.fail(
      new StepIncomplete({
        agent: input.agent,
        sessionID: 'test',
        reason: 'no-report',
      })
    )
  return Schema.decodeEffect(input.report)(answer).pipe(Effect.orDie)
}

/**
 * The comment-cleanup Workflow on in-memory Step Records, with a Comment Sicko
 * whose report `answer` gives per session.
 */
export function layerAnswering(answer: Answer) {
  const host = Layer.mock(AgentHost, {
    run: input => decoded(input, answer(input)),
  })
  return Layer.mergeAll(
    Workflow.layerMemory,
    CommentSicko.layerNoDeps.pipe(Layer.provide(host)),
    DomainSpecificAgents.layer({agents: [CommentSicko.agent]}),
    ReviewTarget.layer
  ).pipe(Layer.provideMerge(Git.layer))
}

/** The same Workflow, with Comment Sicko always giving `judged`. */
export function layerWith(judged: Judged) {
  return layerAnswering(() => judged)
}
