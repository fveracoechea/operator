import type {RuleChangesReport} from '../modules/oxlint/main.ts'
import type {
  Codec,
  RunResult,
  WorkflowDefinition,
} from '../modules/workflow/main.ts'
import type {Schema} from 'effect'

import {Console, Effect, Option} from 'effect'
import {Command, Flag} from 'effect/cli'

import {Files} from '../lib/files.ts'
import {Oxlint} from '../modules/oxlint/main.ts'
import {Workflow} from '../modules/workflow/main.ts'

/** The rule-changes Workflow, whose result the Commands print. */
type RuleChangesDefinition<I extends Codec, E, R> = WorkflowDefinition<
  I,
  Schema.Codec<RuleChangesReport, unknown>,
  E,
  R
>

interface CommandInput<I extends Codec, E, R> {
  readonly name: string
  readonly description: string
  readonly definition: RuleChangesDefinition<I, E, R>
  readonly print: (run: RunResult<RuleChangesReport>) => Effect.Effect<void>
}

/**
 * A Command that runs the rule-changes Workflow on the project `--project`
 * names, whose `.operator/` then holds the run, with the runner flags.
 */
function ruleChangesCommand<I extends Codec, E, R>(
  input: CommandInput<I, E, R>
) {
  const {definition, print} = input
  return Command.make(
    input.name,
    {
      ...Workflow.runnerFlags(definition.input),
      project: Flag.String('project').pipe(
        Flag.withDescription(
          'The project root, holding package.json and bun.lock'
        ),
        Flag.withDefault('.')
      ),
    },
    config =>
      Effect.gen(function* () {
        const workflows = yield* Workflow
        const started = yield* workflows
          .start({definition, runner: config, fromFlags: {}})
          .pipe(
            Effect.provideService(
              Workflow.Directory,
              Files.resolve({root: process.cwd(), path: config.project})
            )
          )
        if (Option.isSome(started)) yield* print(started.value)
      })
  ).pipe(
    Command.withDescription(input.description),
    Command.validate(config =>
      Workflow.checkRunner({runner: config, workflowFlags: []})
    )
  )
}

const LISTS = ['added', 'updated', 'fixed', 'deprecated'] as const

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

interface SummaryInput {
  readonly name: string
  readonly report: RuleChangesReport
}

function summaryOf(input: SummaryInput) {
  const {name, report} = input
  const {reviewed, installed, releases, dropped} = report
  const range = `after the reviewed ${reviewed} and up to the installed ${installed}`
  if (releases.length === 0)
    return `${name} found no oxlint release ${range}; the report is in rule-changes.md.`
  const counts = LISTS.map(list => `${report[list].length} ${list}`).join(', ')
  const drops =
    dropped === 0
      ? ''
      : `, and dropped ${dropped} ${dropped === 1 ? 'entry' : 'entries'} whose commit is not in the notes`
  return `${name} read ${plural(releases.length, 'oxlint release')} ${range}: ${counts} rules${drops}; the report is in rule-changes.md.`
}

/**
 * `operator lint-rule-changes`: the rule-changes Workflow on a project, with
 * the report's Markdown alone on stdout, since scripts and the `oxlint-drift`
 * action read it as text.
 */
export function lintRuleChanges<I extends Codec, E, R>(
  definition: RuleChangesDefinition<I, E, R>
) {
  return ruleChangesCommand({
    name: 'lint-rule-changes',
    description:
      'The oxlint rule changes since the reviewed version, as the oxlint-release-reader reads each release',
    definition,
    print: run =>
      Console.log(Oxlint.markdown(run.result)).pipe(
        Effect.andThen(Console.error(`Run folder: ${run.folder}`))
      ),
  })
}

/**
 * `operator workflow rule-changes`: the same Workflow, which prints its short
 * summary and the run folder like every Workflow subcommand.
 */
export function workflowRuleChanges<I extends Codec, E, R>(
  definition: RuleChangesDefinition<I, E, R>
) {
  return ruleChangesCommand({
    name: definition.name,
    description: definition.summary,
    definition,
    print: run =>
      Console.log(summaryOf({name: definition.name, report: run.result})).pipe(
        Effect.andThen(Console.log(`Run folder: ${run.folder}`))
      ),
  })
}
