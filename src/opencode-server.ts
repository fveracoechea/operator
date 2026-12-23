import {Plugin} from '@opencode/plugin'
import {Effect, Fiber, Layer, ManagedRuntime} from 'effect'

import {Adr} from './modules/adr/main.ts'
import {CodeStyle} from './modules/code-style/main.ts'
import {CommentSicko} from './modules/comment-sicko/main.ts'
import {DomainSpecificAgents} from './modules/domain-specific-agents/main.ts'
import {Oxlint} from './modules/oxlint/main.ts'
import {Review} from './modules/review/main.ts'
import {ShellCommands} from './modules/shell-commands/main.ts'
import {Structure} from './modules/structure/main.ts'
import {Workflow} from './modules/workflow/main.ts'
import {localAgents, registerAgents} from './opencode-server.agents.ts'
import {applyPolicies} from './opencode-server.policies.ts'
import {PUBLISH_ACTION, publishTool} from './opencode-server.publish-review.ts'
import {
  ADR_REVIEW,
  CODE_REVIEW,
  COMMENT_CLEANUP,
  RULE_CHANGES,
  toolOf,
} from './opencode-server.workflows.ts'

const AppLayer = Layer.mergeAll(
  ShellCommands.layer,
  Adr.layer,
  Structure.layer,
  CodeStyle.layer,
  DomainSpecificAgents.layer({
    agents: [
      CommentSicko.agent,
      ...Review.agents,
      Oxlint.releaseReader,
      Adr.critic,
    ],
  }),
  Workflow.layer
)

/**
 * Settings and services added to the application Layer, such as the command
 * that runs operator, which is operator's own `src/cli.ts` when left out.
 */
export interface OperatorPluginInput {
  readonly layer?: Layer.Layer<never>
}

type Stop = () => Promise<void> | void

type Setup = ReturnType<typeof Plugin.define>['setup']

/**
 * A `setup` that runs every stop it has added when it rejects,
 * so a Plugin that loads halfway leaves no runtime and no listener behind.
 */
function stoppingOnFailure(
  setup: (context: Plugin.Context, stops: Stop[]) => Promise<Stop>
): Setup {
  return async context => {
    const stops: Stop[] = []
    try {
      return await setup(context, stops)
    } catch (error) {
      await Promise.all(stops.map(async stop => stop()))
      throw error
    }
  }
}

/**
 * The Plugin in a developer's OpenCode: the Policies, every Domain-specific
 * Agent under the `local` Profile, one tool per Workflow, and `publish_review`
 * behind an ask, on one runtime of the application Layer that lives until
 * OpenCode unloads the Plugin; agents that cannot register are logged, since
 * OpenCode drops the Policies of a setup that fails.
 */
export function operatorPlugin(input: OperatorPluginInput = {}): Plugin.Plugin {
  return Plugin.define({
    id: '@fveracoechea/operator',
    setup: stoppingOnFailure(async (context, stops) => {
      const runtime = ManagedRuntime.make(
        Layer.mergeAll(AppLayer, input.layer ?? Layer.empty)
      )
      stops.push(async () => runtime.dispose())
      const stopPolicies = await applyPolicies({context, runtime})
      stops.push(stopPolicies)
      const watchModels = await runtime.runPromise(
        localAgents().pipe(
          Effect.flatMap(agents =>
            Effect.promise(async () => registerAgents({context, ...agents}))
          ),
          Effect.catchCause(cause =>
            Effect.logWarning(
              'operator: agents: could not register, and the Policies stay on',
              cause
            )
          )
        )
      )
      const watcher =
        watchModels === undefined
          ? undefined
          : runtime.runFork(
              watchModels.pipe(
                Effect.catchCause(cause =>
                  Effect.logWarning(
                    'operator: could not track OpenCode models',
                    cause
                  )
                )
              )
            )
      async function stopWatching() {
        if (watcher !== undefined)
          await runtime.runPromise(Fiber.interrupt(watcher))
      }
      stops.push(stopWatching)
      const {directory} = context.location
      await context.tool.transform(editor => {
        editor.add(toolOf({tool: CODE_REVIEW, directory, runtime}))
        editor.add(toolOf({tool: COMMENT_CLEANUP, directory, runtime}))
        editor.add(
          publishTool({directory, runtime, permission: context.permission})
        )
        editor.add(toolOf({tool: RULE_CHANGES, directory, runtime}))
        editor.add(toolOf({tool: ADR_REVIEW, directory, runtime}))
      })
      await context.permission.hook('evaluate', event => {
        if (event.action !== PUBLISH_ACTION || event.effect !== 'allow') return
        event.effect = 'ask'
        event.message = 'Posts this Review to the pull request as you.'
      })
      return async () => {
        await stopWatching()
        stopPolicies()
        await runtime.dispose()
      }
    }),
  })
}

/**
 * The published server part, `@fveracoechea/operator/server`, and the older
 * `@fveracoechea/operator/opencode` that a shim file re-exports, whose `id`
 * scopes its storage and names it in diagnostics.
 */
const plugin: Plugin.Plugin = operatorPlugin()

// oxlint-disable-next-line import/no-default-export -- OpenCode's loader reads a plugin's default export
export default plugin
