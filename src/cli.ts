#!/usr/bin/env bun
import {BunRuntime, BunServices} from '@effect/platform-bun'
import {
  Cause,
  Config,
  Console,
  Effect,
  Layer,
  Logger,
  Match,
  Option,
  Runtime,
} from 'effect'
import {CliConfig, CliOutput, Command, GlobalFlag} from 'effect/cli'
import {FetchHttpClient} from 'effect/http'

import {adrReview} from './commands/adr-review.ts'
import {claudeHooks} from './commands/claude-hooks.ts'
import {codeStyle} from './commands/code-style.ts'
import {herdr} from './commands/herdr.ts'
import {lintDrift} from './commands/lint-drift.ts'
import {
  lintRuleChanges,
  workflowRuleChanges,
} from './commands/lint-rule-changes.ts'
import {mutate} from './commands/mutate.ts'
import {structure} from './commands/structure.ts'
import {workflow} from './commands/workflow.ts'
import {hooks} from './hooks.ts'
import {OpenCodeService} from './lib/opencode-service.ts'
import {PackageRoot} from './lib/package-root.ts'
import {Adr} from './modules/adr/main.ts'
import {AgentHost} from './modules/agent-host/main.ts'
import {CodeStyle} from './modules/code-style/main.ts'
import {CommentSicko} from './modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {Formatting} from './modules/formatting/main.ts'
import {Git} from './modules/git/main.ts'
import {HerdrPlugin} from './modules/herdr-plugin/main.ts'
import {Hook} from './modules/hook/main.ts'
import {MutationTesting} from './modules/mutation-testing/main.ts'
import {Oxlint} from './modules/oxlint/main.ts'
import {ReviewTarget} from './modules/review-target/main.ts'
import {Review} from './modules/review/main.ts'
import {ShellCommands} from './modules/shell-commands/main.ts'
import {Structure} from './modules/structure/main.ts'
import {Workflow} from './modules/workflow/main.ts'
import {AdrReview} from './workflows/adr-review.ts'
import {CodeReview} from './workflows/code-review.ts'
import {CommentCleanup} from './workflows/comment-cleanup.ts'
import {RuleChanges} from './workflows/rule-changes.ts'

const operator = Command.make('operator').pipe(
  Command.withDescription(
    'Agentic tooling for software projects.\n  Orchestrate coding agents to review code and architecture decisions,\n  find comments to remove, and summarize oxlint rule changes.'
  ),
  Command.withSubcommands([
    claudeHooks({hooks}),
    codeStyle,
    herdr,
    lintDrift,
    lintRuleChanges(RuleChanges),
    mutate,
    structure,
    workflow({
      commentCleanup: CommentCleanup,
      codeReview: CodeReview,
      ruleChanges: workflowRuleChanges(RuleChanges),
      adrReview: adrReview(AdrReview),
    }),
  ])
)

/**
 * Keeps stdout for what a program reads: a usage error prints its help on
 * stderr, and `--version` prints the version alone, as the bin always has.
 */
const presenter: CliOutput.Presenter = {
  present: Effect.fnUntraced(function* (event) {
    const formatter = yield* CliOutput.Formatter
    yield* Match.valueTags(event, {
      Help: ({helpDoc}) => Console.log(formatter.formatHelpDoc(helpDoc)),
      InvalidInvocation: ({helpDoc, errors}) =>
        Console.error(
          `${formatter.formatHelpDoc(helpDoc)}\n${formatter.formatErrors(errors)}`
        ),
      Version: ({version}) => Console.log(version),
    })
  }),
}

const AppLayer = Layer.mergeAll(
  Workflow.layer,
  AgentHost.layer,
  CommentSicko.layer,
  Review.layer,
  ReviewTarget.layer,
  Git.layer,
  HerdrPlugin.layer,
  Hook.layer,
  ShellCommands.layer,
  Adr.layer,
  Formatting.layer,
  Structure.layer,
  CodeStyle.layer,
  MutationTesting.layer,
  Oxlint.layer,
  OpenCodeService.layer,
  CliConfig.layer({builtIns: [GlobalFlag.Help, GlobalFlag.Version]}),
  CliOutput.layerPresenter(presenter),
  Layer.succeed(Logger.LogToStderr, true)
).pipe(
  // oxlint-disable-next-line effecttsgo/unstable-api-usage -- OpenCode's Effect client requires the HttpClient from its exact Effect pin
  Layer.provideMerge([BunServices.layer, FetchHttpClient.layer]),
  Layer.provideMerge(
    DomainSpecificAgents.layer({
      agents: [
        CommentSicko.agent,
        ...Review.agents,
        Oxlint.releaseReader,
        Adr.critic,
      ],
    })
  )
)

/**
 * The token for GitHub's API, `GH_TOKEN` first as `gh` reads it, then the
 * `GITHUB_TOKEN` a GitHub workflow sets.
 */
const githubToken = Effect.gen(function* () {
  const gh = yield* Config.option(Config.Redacted('GH_TOKEN'))
  if (Option.isSome(gh)) return gh
  return yield* Config.option(Config.Redacted('GITHUB_TOKEN'))
})

const main = Effect.gen(function* () {
  const version = yield* PackageRoot.version
  const token = yield* githubToken
  const command = Command.runWith(operator, {version})(Bun.argv.slice(2))
  return yield* command.pipe(Effect.provideService(Oxlint.GitHubToken, token))
})

/**
 * `runMain` logs a failure outside the application Layer, on stdout, which a
 * hook or script reads as data, so the failure is logged here, on stderr.
 */
function report(cause: Cause.Cause<unknown>) {
  if (Cause.hasInterruptsOnly(cause)) return Effect.void
  if (!cause.pipe(Cause.squash, Runtime.getErrorReported)) return Effect.void
  return Effect.logError(cause).pipe(
    Effect.provideService(Logger.LogToStderr, true)
  )
}

main.pipe(
  Effect.tapCause(report),
  Effect.provide(AppLayer.pipe(Layer.tapCause(report))),
  BunRuntime.runMain({disableErrorReporting: true})
)
