import type {Outcome, Published} from '../modules/adr/main.ts'
import type {Codec, WorkflowDefinition} from '../modules/workflow/main.ts'
import type {Schema} from 'effect'

import {Console, Effect, Option} from 'effect'
import {CliError, Command, Flag} from 'effect/cli'

import {Adr} from '../modules/adr/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/** The adr-review result fields the Command prints. */
interface AdrReviewResult {
  readonly outcome: Outcome
  readonly report: string
  readonly published?: Published
}

/** The adr-review Workflow, whose result the Command prints. */
type AdrReviewDefinition<I extends Codec, E, R> = WorkflowDefinition<
  I,
  Schema.Codec<AdrReviewResult, unknown>,
  E,
  R
>

interface TargetFlags {
  readonly pr: Option.Option<number>
  readonly base: Option.Option<string>
}

/** A pull request when `--pr` names one, otherwise the working tree. */
function targetOf(flags: TargetFlags) {
  const {pr, base} = flags
  return Option.match(pr, {
    onSome: number => ({_tag: 'PullRequest', number}),
    onNone: () =>
      Option.match(base, {
        onNone: () => ({_tag: 'WorkingTree'}),
        onSome: branch => ({_tag: 'WorkingTree', base: branch}),
      }),
  })
}

/**
 * `operator workflow adr-review`: the ADR review of the working tree or a pull
 * request, which exits 1 when the review fails or did not complete, and never
 * posts from its flags.
 */
export function adrReview<I extends Codec, E, R>(
  definition: AdrReviewDefinition<I, E, R>
) {
  return Command.make(
    definition.name,
    {
      ...Workflow.runnerFlags(definition.input),
      base: Flag.String('base').pipe(
        Flag.withDescription(
          "The branch the working tree is diffed against, origin's default branch when left out"
        ),
        Flag.optional
      ),
      pr: Flag.Int('pr').pipe(
        Flag.withDescription(
          'The pull request on origin to review, instead of the working tree'
        ),
        Flag.optional
      ),
    },
    config =>
      Effect.gen(function* () {
        const workflows = yield* Workflow
        const started = yield* workflows.start({
          definition,
          runner: config,
          fromFlags: {target: targetOf(config)},
        })
        if (Option.isNone(started)) return undefined
        const run = started.value
        const {outcome, report} = run.result
        const summary = Adr.summary({name: definition.name, outcome})
        yield* Console.log(summary)
        yield* Console.log(`Report: ${report}`)
        yield* Console.log(`Run folder: ${run.folder}`)
        if (Adr.failsCheck(outcome))
          return yield* new CliError.UserError({
            cause: outcome,
            userMessage: summary,
          })
        return undefined
      })
  ).pipe(
    Command.withDescription(definition.summary),
    Command.validate(config => {
      const hasPr = Option.isSome(config.pr)
      const hasBase = Option.isSome(config.base)
      if (hasPr && hasBase)
        return Effect.fail(
          new CliError.ValidationError({
            message:
              "--pr reviews against the pull request's own base, so it takes no --base.",
          })
        )
      return Workflow.checkRunner({
        runner: config,
        workflowFlags: [
          ...(hasPr ? ['--pr'] : []),
          ...(hasBase ? ['--base'] : []),
        ],
      })
    })
  )
}
