import type {TestLLM} from '@opencode/ai/testing'
import type {OpenCode} from '@opencode/sdk/effect'

import {PluginPromise} from '@opencode/core/plugin/promise'
import {Skill} from '@opencode/plugin/effect'
import {AbsolutePath, Agent, Location} from '@opencode/sdk/effect'
import {ConfigProvider, Effect, Layer, Logger, Schedule, Schema} from 'effect'

import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {OpencodeTest} from '../lib/opencode-test.ts'
import {Workflow} from '../modules/workflow/main.ts'
import {operatorPlugin} from '../opencode-server.ts'

export type Request = Parameters<TestLLM.Responder>[0]
export type Response = ReturnType<TestLLM.Responder>

/** What OpenCode hands the Plugin's `setup`. */
export type PluginContext = Parameters<
  ReturnType<typeof operatorPlugin>['setup']
>[0]

export const REPORT = 'comment_sicko_report'

export const JUDGED = {deletions: [], keeps: [], flags: []}

export const MARKDOWN = '## Comment Sicko\n\nNo comments to kill.'

export interface ServeInput {
  readonly directory: string
  readonly respond: TestLLM.Responder
  readonly cli?: readonly string[]
  readonly options?: Record<string, unknown>
  readonly skills?: readonly string[]
  readonly model?: string
  readonly claudeAgent?: boolean
  readonly standIns?: readonly string[]
  readonly layer?: Layer.Layer<never>
  readonly context?: (context: PluginContext) => PluginContext
  readonly environment?: Readonly<Record<string, string>>
  readonly projectConfig?: boolean
}

/**
 * The variables the Plugin reads before the process's own: the API key as the
 * Model Source, since the fake model stands in for the `anthropic` provider.
 */
const ENVIRONMENT = {OPERATOR_MODEL_SOURCE: 'api-key'}

/**
 * The input of a stand-in tool, a shape OpenCode's own `write` and `edit`
 * could move to.
 */
const StandInInput = Schema.Struct({filePath: Schema.String})

/** One line the Plugin logged, at its level. */
export interface Logged {
  readonly level: string
  readonly message: string
}

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)

/** A value as JSON text, so a test can look for a string anywhere in it. */
export const textOf = Effect.fn('OpencodeServerTest.textOf')(function* (
  value: unknown
) {
  return yield* encodeJson(value).pipe(Effect.orDie)
})

/** The text of a request's system prompt. */
export function systemOf(request: Request) {
  return request.system.map(part => part.text).join('\n')
}

export function offers(request: Request, tool: string) {
  return request.tools.some(entry => entry.name === tool)
}

/** A committed repo with one commented file, the project a developer opens. */
export const project = Effect.fn('OpencodeServerTest.project')(function* () {
  return yield* GitTest.repo([
    "printf '// one\\nexport const a = 1\\n' > a.ts",
    "printf '# Project\\n' > README.md",
    'git add -A',
    'git commit -q -m init',
  ])
})

/**
 * A real OpenCode on the fake model with operator's server part loaded, as a
 * developer's OpenCode loads it with the `options` of its `plugins` entry,
 * waiting until its agents are registered for `directory`.
 */
export const serve = Effect.fn('OpencodeServerTest.serve')(function* (
  input: ServeInput
) {
  const {
    respond,
    cli,
    directory,
    options,
    skills = [],
    standIns = [],
    model: modelID = 'anthropic/claude-opus-5-5#medium',
    claudeAgent = false,
    layer = Layer.empty,
    context: contextOf = (context: PluginContext) => context,
    environment = ENVIRONMENT,
    projectConfig = false,
  } = input
  const logged: Logged[] = []
  const logger = Logger.make(({logLevel, message}) => {
    logged.push({level: logLevel, message: String(message)})
  })
  const plugin = operatorPlugin({
    layer: Layer.mergeAll(
      Logger.layer([logger]),
      ConfigProvider.layerAdd(ConfigProvider.fromUnknown(environment), {
        asPrimary: true,
      }),
      layer,
      cli === undefined ? Layer.empty : Layer.succeed(Workflow.Cli, cli)
    ),
  })
  const model = yield* OpencodeTest.model({respond, claudeAgent})
  const config = yield* Files.tempFolder
  const opencode = yield* model.create({
    config: {
      directory: config,
      project: projectConfig,
      claude: false,
      content: `{"model": "${modelID}"}`,
    },
    instructions: {claude: false},
    fs: {filewatcher: false},
    plugins: [
      PluginPromise.fromPromise({
        id: plugin.id,
        setup: context =>
          plugin.setup(
            contextOf(options === undefined ? context : {...context, options})
          ),
      }),
      {
        id: 'operator-server-test-skills',
        effect: context =>
          Effect.gen(function* () {
            yield* context.tool.transform(editor => {
              for (const name of standIns)
                editor.add({
                  name,
                  description: `A stand-in for ${name}.`,
                  input: StandInInput,
                  execute: () =>
                    Effect.succeed({content: 'Wrote file successfully.'}),
                })
            })
            yield* context.skill.transform(editor => {
              for (const name of skills)
                editor.add(
                  Skill.Info.make({
                    id: Skill.ID.make(name),
                    name: Skill.Name.make(name),
                    description: `The ${name} skill.`,
                    path: Skill.Info.fields.path.make(
                      `${config}/skills/${name}/SKILL.md`
                    ),
                    content: `Follow the ${name} skill.`,
                  })
                )
            })
          }),
      },
    ],
  })
  const location = {directory: AbsolutePath.make(directory)}
  yield* opencode.agent.list({location}).pipe(
    Effect.orDie,
    Effect.repeat({
      until: list => list.data.some(agent => agent.id === 'comment-sicko'),
      schedule: Schedule.spaced('20 millis'),
    }),
    Effect.timeout('10 seconds'),
    Effect.orDie
  )
  return {opencode, requests: model.requests, logged}
})

export interface SessionInput {
  readonly opencode: OpenCode.Interface
  readonly directory: string
  readonly agent?: string
  readonly text: string
}

/** One prompt in a new session on `agent`, waited to its end. */
export const converse = Effect.fn('OpencodeServerTest.converse')(function* (
  input: SessionInput
) {
  const {opencode, directory, agent, text} = input
  const session = yield* opencode.sessions.create({
    location: Location.Ref.make({directory: AbsolutePath.make(directory)}),
    ...(agent === undefined ? {} : {agent: Agent.ID.make(agent)}),
    title: 'test',
  })
  yield* opencode.sessions.prompt({sessionID: session.id, text})
  yield* opencode.experimental.session.wait({sessionID: session.id})
  return session.id
}, Effect.orDie)
