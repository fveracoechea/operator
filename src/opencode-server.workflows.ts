import type {
  Codec,
  SpawnInput,
  SpawnResult,
  WorkflowDefinition,
} from './modules/workflow/main.ts'
import type {ManagedRuntime} from 'effect'

import {Effect, Schema} from 'effect'

import {Workflow} from './modules/workflow/main.ts'
import {AdrReview} from './workflows/adr-review.ts'
import {CodeReview} from './workflows/code-review.ts'
import {CommentCleanup} from './workflows/comment-cleanup.ts'
import {RuleChanges} from './workflows/rule-changes.ts'

/** A Schema as a Standard Schema that also carries its JSON Schema. */
export function standard<S extends Schema.Codec<unknown, unknown>>(schema: S) {
  return schema.pipe(Schema.toStandardSchemaV1, Schema.toStandardJSONSchemaV1)
}

/**
 * A Workflow as a tool: the parameters the model fills in, the Workflow input
 * they become, and what the model should do with the run's files.
 */
interface WorkflowTool<
  P extends Codec,
  I extends Codec,
  O extends Codec,
  E,
  R,
> {
  readonly definition: WorkflowDefinition<I, O, E, R>
  readonly parameters: P
  readonly input: (parameters: P['Type']) => I['Type']
  readonly guidance: string
}

/**
 * The comment-cleanup tool always returns the patch, so the session audits it
 * before anything touches the tree.
 */
export const COMMENT_CLEANUP = {
  definition: CommentCleanup,
  parameters: Schema.Struct({target: CommentCleanup.input.fields.target}),
  input: parameters => ({...parameters, deliver: 'return' as const}),
  guidance:
    'It never changes the working tree: audit flags.md and patch.diff, then apply what you accept with git apply.',
} satisfies WorkflowTool<
  Schema.Struct<{readonly target: typeof CommentCleanup.input.fields.target}>,
  typeof CommentCleanup.input,
  typeof CommentCleanup.result,
  unknown,
  unknown
>

/**
 * The code-review tool only drafts, so nothing is posted from the session
 * until `publish_review` continues the run.
 */
export const CODE_REVIEW = {
  definition: CodeReview,
  parameters: Schema.Struct({target: CodeReview.input.fields.target}),
  input: parameters => parameters,
  guidance:
    'This tool never posts: read review.md for the draft Review, and result.json for why a run stopped. On a pull request, publish_review posts the draft once the developer approves it.',
} satisfies WorkflowTool<
  Schema.Struct<{readonly target: typeof CodeReview.input.fields.target}>,
  typeof CodeReview.input,
  typeof CodeReview.result,
  unknown,
  unknown
>

/** The adr-review tool never publishes, since only CI posts its comment. */
export const ADR_REVIEW = {
  definition: AdrReview,
  parameters: Schema.Struct({target: AdrReview.input.fields.target}),
  input: parameters => parameters,
  guidance:
    'It never posts: read adr-review.md for the verdict on each changed ADR.',
} satisfies WorkflowTool<
  Schema.Struct<{readonly target: typeof AdrReview.input.fields.target}>,
  typeof AdrReview.input,
  typeof AdrReview.result,
  unknown,
  unknown
>

/** The rule-changes tool reads the session's own project, so it takes nothing. */
export const RULE_CHANGES = {
  definition: RuleChanges,
  parameters: RuleChanges.input,
  input: parameters => parameters,
  guidance:
    "It reads this project's reviewed and installed oxlint: read rule-changes.md for the report.",
} satisfies WorkflowTool<
  typeof RuleChanges.input,
  typeof RuleChanges.input,
  typeof RuleChanges.result,
  unknown,
  unknown
>

/** What the model reads of a finished run: its summary and its files. */
function replyOf(spawned: SpawnResult<unknown>) {
  const files = spawned.files.map(file => `- ${file}`).join('\n')
  return `${spawned.summary}\nFiles:\n${files}`
}

/** The part of OpenCode's tool context a Workflow tool reads: its stop. */
export interface ToolCall {
  readonly signal: AbortSignal
}

/** The session's project, and the command that runs operator there. */
export interface ToolPlace {
  readonly directory: string
  readonly runtime: ManagedRuntime.ManagedRuntime<Workflow, unknown>
}

interface SpawnRunInput<I extends Codec, O extends Codec, E, R> {
  readonly spawn: Effect.Effect<SpawnInput<I, O, E, R>>
  readonly runtime: ToolPlace['runtime']
  readonly signal: AbortSignal
}

/**
 * Spawns a tool call's run, which the call's stop kills, and replies with the
 * run's summary and files.
 */
export async function spawnRun<I extends Codec, O extends Codec, E, R>(
  input: SpawnRunInput<I, O, E, R>
) {
  const {runtime, signal} = input
  const run = Effect.gen(function* () {
    const workflow = yield* Workflow
    const spawn = yield* input.spawn
    return yield* workflow.spawn(spawn)
  })
  const spawned = await runtime.runPromise(run, {signal})
  return {
    content: replyOf(spawned),
    metadata: {runId: spawned.runId, folder: spawned.folder},
  }
}

interface ToolInput<
  P extends Codec,
  I extends Codec,
  O extends Codec,
  E,
  R,
> extends ToolPlace {
  readonly tool: WorkflowTool<P, I, O, E, R>
}

/** The tool that spawns one Workflow on the session's project. */
export function toolOf<P extends Codec, I extends Codec, O extends Codec, E, R>(
  input: ToolInput<P, I, O, E, R>
) {
  const {tool, directory, runtime} = input
  const {definition} = tool
  return {
    name: `operator_${definition.name.replaceAll('-', '_')}`,
    description: `${definition.summary}. Runs \`operator workflow ${definition.name}\` in its own process, as CI does, and returns its summary and the files in its run folder; read result.json for the details. ${tool.guidance}`,
    input: standard(tool.parameters),
    options: {codemode: false},
    execute: async (parameters: P['Type'], context: ToolCall) =>
      spawnRun({
        spawn: Effect.succeed({
          definition,
          input: tool.input(parameters),
          cwd: directory,
          profile: 'local',
        }),
        runtime,
        signal: context.signal,
      }),
  }
}
