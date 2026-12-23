import type {ToolCall, ToolPlace} from './opencode-server.workflows.ts'
import type {Plugin} from '@opencode/plugin'

import {Effect, Schema} from 'effect'

import {Decision} from './modules/review/main.ts'
import {RunId} from './modules/workflow/main.ts'
import {spawnRun, standard} from './opencode-server.workflows.ts'
import {CodeReview} from './workflows/code-review.ts'

/**
 * `publish_review`'s parameters: the code-review run that awaits approval, and
 * the developer's decision on its draft, as `--continue` and `--approval` take
 * them.
 */
const PublishReviewInput = Schema.Struct({run: RunId, ...Decision.fields})

const encodeDecision = Schema.encodeEffect(Schema.fromJsonString(Decision))

/**
 * The permission action `publish_review` asserts before it runs, which the
 * Plugin turns from allow to ask, so no rule posts a review unasked.
 */
export const PUBLISH_ACTION = 'publish_review'

/** The part of OpenCode's tool context `publish_review` asks with. */
interface PublishCall extends ToolCall {
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly id: string
}

interface PublishPlace extends ToolPlace {
  readonly permission: Pick<Plugin.Context['permission'], 'assert'>
}

/**
 * The tool that continues a code-review run with the developer's decision,
 * once the developer answers OpenCode's ask for this call; the ask names no
 * resource to save, so "always" allows no later call.
 */
export function publishTool(input: PublishPlace) {
  const {directory, runtime, permission} = input
  return {
    name: PUBLISH_ACTION,
    description: `Approve and post the draft of a code-review run on a pull request: keep the findings you name by id, replace the text of any you edit, and post the event you give, or the one the kept findings call for. OpenCode asks the developer before every call. Runs \`operator workflow code-review --continue <run> --approval <decision>\` in its own process and returns its summary and the files in its run folder.`,
    input: standard(PublishReviewInput),
    options: {codemode: false, permission: PUBLISH_ACTION},
    execute: async (
      parameters: typeof PublishReviewInput.Type,
      context: PublishCall
    ) => {
      const {run, ...decision} = parameters
      await permission.assert({
        sessionID: context.sessionID,
        agent: context.agent,
        action: PUBLISH_ACTION,
        resources: [run],
        metadata: {...decision},
        source: {type: 'tool', messageID: context.messageID, id: context.id},
      })
      return spawnRun({
        spawn: encodeDecision(decision).pipe(
          Effect.orDie,
          Effect.map(approval => ({
            definition: CodeReview,
            continue: run,
            flags: ['--approval', approval],
            cwd: directory,
            profile: 'local',
          }))
        ),
        runtime,
        signal: context.signal,
      })
    },
  }
}
