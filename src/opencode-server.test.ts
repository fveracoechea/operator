import type {Request, Response} from './fixtures/opencode-server.ts'
import type {SessionMessage} from '@opencode/sdk/effect'

import {AbsolutePath} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {Effect, Schedule, Schema} from 'effect'

import {GPT, scripted, write} from './fixtures/opencode-calls.ts'
import {
  JUDGED,
  MARKDOWN,
  REPORT,
  converse,
  offers,
  project,
  serve,
  systemOf,
  textOf,
} from './fixtures/opencode-server.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'
import {OpencodeTest} from './lib/opencode-test.ts'
import {PackageRoot} from './lib/package-root.ts'
import {Subprocess} from './lib/subprocess.ts'

/**
 * Comment Sicko's side of a conversation: its report call, then the same
 * report as Markdown.
 */
function sicko() {
  let turn = 0
  return (): Response => {
    turn += 1
    return turn === 1
      ? OpencodeTest.toolCall('call-report', REPORT, JUDGED)
      : OpencodeTest.text(MARKDOWN, `sicko-${turn}`)
  }
}

/** The text a message holds: its prose, or an assistant's text parts. */
function textIn(message: SessionMessage.Info) {
  if (message.type === 'assistant')
    return message.content
      .flatMap(part => (part.type === 'text' ? [part.text] : []))
      .join('\n')
  if ('text' in message) return message.text
  return ''
}

/** The content of each completed tool call in the session, as text. */
function toolResults(context: readonly SessionMessage.Info[]) {
  return context.flatMap(message =>
    message.type === 'assistant'
      ? message.content.flatMap(part =>
          part.type === 'tool' && part.state.status === 'completed'
            ? part.state.content.flatMap(item =>
                item.type === 'text' ? [item.text] : []
              )
            : []
        )
      : []
  )
}

function untitled(request: Request) {
  return request.tools.length === 0
}

/** A request of a session on Comment Sicko, whose prompt opens with its cry. */
function isSicko(request: Request) {
  return systemOf(request).includes('Yes... Ha ha ha... Yes!')
}

const Manifest = Schema.Struct({
  exports: Schema.Struct({
    './server': Schema.Struct({default: Schema.String}),
  }),
})

/**
 * The comment-sicko agent a served Plugin registered in an environment of
 * `environment`.
 */
const commentSicko = Effect.fn('OpencodeServerTest.commentSicko')(function* (
  environment: Readonly<Record<string, string>>
) {
  const directory = yield* project()
  const {opencode} = yield* serve({
    directory,
    respond: () => OpencodeTest.text('title', 'title'),
    environment,
    model: GPT,
  })
  const listed = yield* opencode.agent
    .list({location: {directory: AbsolutePath.make(directory)}})
    .pipe(Effect.orDie)
  return listed.data.find(entry => entry.id === 'comment-sicko')
})

describe('the server part in OpenCode', () => {
  test('loads under the rule that OpenCode serves a plugin its own @opencode/plugin', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const manifest = yield* Files.readJson({
          path: `${PackageRoot.path}/package.json`,
          schema: Manifest,
        }).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie)
        const server = `${PackageRoot.path}/${manifest.exports['./server'].default}`
        const loaded = yield* Subprocess.run({
          cmd: [
            'bun',
            '--preload',
            `${PackageRoot.path}/src/fixtures/opencode-loader.ts`,
            '--eval',
            'await import(process.argv.at(-1))',
            server,
          ],
        })
        expect(loaded).toMatchObject({exitCode: 0, stderr: ''})
      }),
    }))
})

describe('the server part registers each Domain-specific Agent', () => {
  test('registers every agent file in opencode/agents', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const {opencode} = yield* serve({
          directory,
          respond: () => OpencodeTest.text('title', 'title'),
        })
        const listed = yield* opencode.agent
          .list({location: {directory: AbsolutePath.make(directory)}})
          .pipe(Effect.orDie)
        const files = yield* Files.glob({
          cwd: `${PackageRoot.path}/opencode/agents`,
          pattern: '*.md',
        })
        const ids = new Set<string>(listed.data.map(agent => agent.id))
        expect(files.length).toBeGreaterThan(0)
        expect(
          files
            .map(file => file.replace(/\.md$/u, ''))
            .filter(id => !ids.has(id))
        ).toEqual([])
      }),
    }))

  test("registers agents on OpenCode's resolved default when OPERATOR_MODEL_SOURCE is unset", async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const {opencode} = yield* serve({
          directory,
          respond: () => OpencodeTest.text('title', 'title'),
          environment: {},
          model: GPT,
        })
        const location = {directory: AbsolutePath.make(directory)}
        const listed = yield* opencode.agent.list({location}).pipe(
          Effect.repeat({
            until: list =>
              list.data.some(
                agent =>
                  agent.id === 'comment-sicko' &&
                  agent.model?.providerID === 'openai'
              ),
            schedule: Schedule.spaced('20 millis'),
          }),
          Effect.timeout('5 seconds')
        )
        expect(
          listed.data.find(agent => agent.id === 'comment-sicko')?.model
        ).toMatchObject({providerID: 'openai', id: 'gpt-5.5'})
      }),
    }))

  test('keeps the Claude subscription as an explicit override', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const agent = yield* commentSicko({
          OPERATOR_MODEL_SOURCE: 'subscription',
        })
        expect(agent?.model).toMatchObject({
          providerID: 'claude-agent',
          id: 'opus',
          variant: 'medium',
        })
      }),
    }))

  test('registers each agent on its own model when OPERATOR_MODEL_SOURCE says api-key', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const agent = yield* commentSicko({OPERATOR_MODEL_SOURCE: 'api-key'})
        expect(agent?.model).toMatchObject({
          providerID: 'anthropic',
          id: 'claude-opus-5-5',
          variant: 'medium',
        })
      }),
    }))

  test('registers comment-sicko as a visible agent mode and subagent on its model, under the local Profile', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const {opencode} = yield* serve({
          directory,
          respond: () => OpencodeTest.text('title', 'title'),
        })
        const listed = yield* opencode.agent
          .list({location: {directory: AbsolutePath.make(directory)}})
          .pipe(Effect.orDie)
        const agent = listed.data.find(entry => entry.id === 'comment-sicko')
        expect(agent).toMatchObject({
          mode: 'all',
          hidden: false,
          description:
            'A deranged comment-hater that savors deletion and condemns workaround code.',
          model: {
            providerID: 'anthropic',
            id: 'claude-opus-5-5',
            variant: 'medium',
          },
          steps: 60,
        })
        expect(agent?.permissions[0]).toEqual({
          action: '*',
          resource: '*',
          effect: 'deny',
        })
        expect(agent?.permissions).toContainEqual({
          action: 'subagent',
          resource: 'explore',
          effect: 'allow',
        })
        expect(agent?.permissions).toContainEqual({
          action: REPORT,
          resource: '*',
          effect: 'allow',
        })
        expect(agent?.permissions).toContainEqual({
          action: 'skill',
          resource: 'no-comments',
          effect: 'allow',
        })
      }),
    }))

  test('as an agent mode, it runs with its prompt and the local Profile, calls its report tool, ends with the report as Markdown, and writes nothing', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const answer = sicko()
        const {opencode, requests} = yield* serve({
          directory,
          environment: {},
          model: GPT,
          respond: request =>
            untitled(request) ? OpencodeTest.text('title', 'title') : answer(),
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          agent: 'comment-sicko',
          text: 'Judge a.ts.',
        })
        const seen = yield* requests
        const first = seen.find(request => isSicko(request))
        const firstText = first === undefined ? '' : yield* textOf(first)
        const reportOffered =
          first === undefined ? false : offers(first, REPORT)
        const context = yield* opencode.sessions
          .context({sessionID})
          .pipe(Effect.orDie)
        const last = context.findLast(message => message.type === 'assistant')
        const status = yield* Subprocess.run({
          cmd: ['git', 'status', '--porcelain', '--ignored'],
          cwd: directory,
        })
        expect(reportOffered).toBe(true)
        expect(first?.model).toMatchObject({id: 'gpt-5.5'})
        expect(firstText).toContain('# Comment Sicko')
        expect(firstText).toContain('You run under the local Profile.')
        expect(toolResults(context)).toEqual([
          'Report received. Now write the same report as Markdown as your last message.',
        ])
        expect(last === undefined ? '' : textIn(last)).toBe(MARKDOWN)
        expect(status.stdout).toBe('')
      }),
    }))

  test('as a subagent, the build agent sees it, and gets its Markdown report back as the background result', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const answer = sicko()
        let parentTurn = 0
        const {opencode, requests} = yield* serve({
          directory,
          environment: {},
          model: GPT,
          respond: request => {
            if (untitled(request)) return OpencodeTest.text('title', 'title')
            if (isSicko(request)) return answer()
            parentTurn += 1
            return parentTurn === 1
              ? OpencodeTest.toolCall('call-sub', 'subagent', {
                  agent: 'comment-sicko',
                  description: 'Judge comments',
                  prompt: 'Judge a.ts.',
                })
              : OpencodeTest.text('Noted.', `parent-${parentTurn}`)
          },
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          text: 'Have Comment Sicko judge a.ts.',
        })
        const context = yield* opencode.sessions.context({sessionID}).pipe(
          Effect.orDie,
          Effect.repeat({
            until: messages =>
              messages.some(
                message =>
                  message.type !== 'assistant' &&
                  textIn(message).includes(MARKDOWN)
              ),
            schedule: Schedule.spaced('50 millis'),
          }),
          Effect.timeout('20 seconds'),
          Effect.orDie
        )
        const seen = yield* requests
        expect(seen.find(request => isSicko(request))?.model).toMatchObject({
          id: 'gpt-5.5',
        })
        const parent = seen.find(
          request => !untitled(request) && !isSicko(request)
        )
        const parentText = parent === undefined ? '' : yield* textOf(parent)
        expect(parent === undefined ? false : offers(parent, REPORT)).toBe(
          false
        )
        expect(parentText).toContain(
          '- comment-sicko: A deranged comment-hater that savors deletion and condemns workaround code.'
        )
        const delivered = context.find(
          message =>
            message.type !== 'assistant' && textIn(message).includes(MARKDOWN)
        )
        expect(delivered === undefined ? '' : textIn(delivered)).toContain(
          '<background-result'
        )
      }),
    }))

  test('as an agent mode, a write to the checkout that the model calls changes nothing', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const script = scripted()
        const {opencode} = yield* serve({directory, respond: script.respond})
        const key = script.add([write(`${directory}/a.ts`, '// changed\n')])
        yield* converse({
          opencode,
          directory,
          agent: 'comment-sicko',
          text: `Run ${key}.`,
        })
        const status = yield* Subprocess.run({
          cmd: ['git', 'status', '--porcelain', '--ignored'],
          cwd: directory,
        })
        expect(status.stdout).toBe('')
      }),
    }))
})
