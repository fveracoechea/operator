import type {AgentHostShape} from './main.ts'
import type {StepIncompleteReason} from './schemas.ts'

import {Effect, Schema} from 'effect'

import {StepIncomplete} from './errors.ts'

/** The report each agent hands back, or why its session gives none. */
export type TestReports = Readonly<
  Record<
    string,
    {readonly report: unknown} | {readonly incomplete: StepIncompleteReason}
  >
>

/**
 * A host with no model: each agent answers with its canned report, decoded with
 * the caller's Schema.
 */
export function makeTest(reports: TestReports) {
  return Effect.sync(
    () =>
      ({
        run: input => {
          const canned = reports[input.agent] ?? {incomplete: 'no-report'}
          if ('incomplete' in canned)
            return Effect.fail(
              new StepIncomplete({
                agent: input.agent,
                sessionID: 'test',
                reason: canned.incomplete,
              })
            )
          return Schema.decodeUnknownEffect(input.report)(canned.report).pipe(
            Effect.orDie
          )
        },
      }) satisfies AgentHostShape
  )
}
