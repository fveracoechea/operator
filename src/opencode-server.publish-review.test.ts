import type {Request, Response} from './fixtures/opencode-server.ts'
import type {OpenCode, Permission, SessionMessage} from '@opencode/sdk/effect'

import {AbsolutePath, Location} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schedule, Schema} from 'effect'

import {converse, offers, project, serve} from './fixtures/opencode-server.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'
import {OpencodeTest} from './lib/opencode-test.ts'

const TOOL = 'publish_review'

const BLOCKER = 'bbbbbbbbbbbb'
const NICE = 'aaaaaaaaaaaa'

const DECIDED = {
  run: 'r1',
  keep: [BLOCKER, NICE],
  edits: [{id: BLOCKER, body: 'Use a + b.'}],
  event: 'COMMENT',
}

/** The build agent's side: one call of the tool, then a plain answer. */
function calls(input: unknown) {
  let turn = 0
  return (request: Request): Response => {
    if (!offers(request, TOOL)) return OpencodeTest.text('title', 'title')
    turn += 1
    return turn === 1
      ? OpencodeTest.toolCall('call-publish', TOOL, input)
      : OpencodeTest.text('Done.', `done-${turn}`)
  }
}

/** The finished calls of the tool in the session, as its result text. */
function results(context: readonly SessionMessage.Info[]) {
  return context.flatMap(message =>
    message.type === 'assistant'
      ? message.content.flatMap(part => {
          if (part.type !== 'tool' || part.name !== TOOL) return []
          if (part.state.status === 'error') return [part.state.error.message]
          if (part.state.status !== 'completed') return []
          return part.state.content.flatMap(item =>
            item.type === 'text' ? [item.text] : []
          )
        })
      : []
  )
}

/** The `result.json` of a run that posted, as the command writes it. */
const PUBLISHED =
  '{"_tag":"Published","published":{"url":"https://github.com/o/r/pull/7#pullrequestreview-1","event":"COMMENT","intended":"COMMENT","comments":2,"ownPullRequest":false},"review":"review.md"}'

/**
 * A stand-in for `operator`, which writes its arguments to `argv` beside itself
 * and runs `body` in the folder of the run it continues, `$folder`.
 */
const fakeCli = Effect.fn('PublishReviewTest.fakeCli')(function* (
  body: string
) {
  const bin = yield* Files.tempFolder
  yield* Files.writeText({
    path: `${bin}/operator`,
    text: [
      'printf "%s\\n" "$@" > "$(dirname "$0")/argv"',
      'while [ "$1" != "--continue" ]; do shift; done',
      'folder="$PWD/.operator/runs/$2"',
      'mkdir -p "$folder"',
      body,
    ].join('\n'),
  })
  return {cli: ['bash', `${bin}/operator`], argv: `${bin}/argv`}
})

interface AskedInput {
  readonly opencode: OpenCode.Interface
  readonly directory: string
  readonly text: string
  readonly reply: Permission.Reply
  readonly argv: string
}

/**
 * One prompt in a session whose rules allow every action, waited to its end:
 * it waits for OpenCode to ask the developer, notes whether operator ran before
 * the answer, and answers with `reply`.
 */
const converseAsked = Effect.fn('PublishReviewTest.converseAsked')(function* (
  input: AskedInput
) {
  const {opencode, directory, text, reply, argv} = input
  const session = yield* opencode.sessions.create({
    location: Location.Ref.make({directory: AbsolutePath.make(directory)}),
    title: 'test',
    permissions: [{action: '*', resource: '*', effect: 'allow'}],
  })
  const sessionID = session.id
  yield* opencode.sessions.prompt({sessionID, text})
  const [asked] = yield* opencode.permission.list({sessionID}).pipe(
    Effect.repeat({
      until: list => list.length > 0,
      schedule: Schedule.spaced('20 millis'),
    }),
    Effect.timeout('10 seconds')
  )
  const ranBeforeReply = yield* Files.exists(argv)
  if (asked !== undefined)
    yield* opencode.permission.reply({
      sessionID,
      requestID: asked.id,
      decision: reply,
    })
  yield* opencode.experimental.session.wait({sessionID})
  const context = yield* opencode.sessions.context({sessionID})
  return {asked, ranBeforeReply, context}
}, Effect.orDie)

const Parameters = Schema.Struct({
  properties: Schema.Record(Schema.String, Schema.Unknown),
})

describe('publish_review', () => {
  test('is offered with the run and the decision as its parameters', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const {opencode, requests} = yield* serve({
          directory,
          respond: () => OpencodeTest.text('Hi.', 'hi'),
        })
        yield* converse({opencode, directory, text: 'Hello.'})
        const seen = yield* requests
        const tool = seen
          .flatMap(request => request.tools)
          .find(entry => entry.name === TOOL)
        const parameters =
          tool !== undefined && 'inputSchema' in tool
            ? Schema.decodeUnknownOption(Parameters)(tool.inputSchema)
            : Option.none()
        expect(tool?.description).toContain('code-review run')
        expect(
          Option.map(parameters, ({properties}) => Object.keys(properties))
        ).toEqual(Option.some(['run', 'keep', 'edits', 'event']))
      }),
    }))

  test('asks the developer in a session whose rules allow everything, then continues the run with the decision as --approval, and returns its summary and files', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli(
          [
            `printf '%s\\n' '${PUBLISHED}' > "$folder/result.json"`,
            'echo "code-review posted a review that comments, with 2 inline comments."',
          ].join('\n')
        )
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls(DECIDED),
        })
        const {asked, ranBeforeReply, context} = yield* converseAsked({
          opencode,
          directory,
          text: 'Post the review of run r1.',
          reply: 'once',
          argv: fake.argv,
        })
        const argv = yield* Files.readText(fake.argv)
        expect(asked).toMatchObject({
          action: TOOL,
          resources: ['r1'],
          metadata: {
            keep: [BLOCKER, NICE],
            edits: [{id: BLOCKER, body: 'Use a + b.'}],
            event: 'COMMENT',
          },
        })
        expect(asked?.save).toBeUndefined()
        expect(ranBeforeReply).toBe(false)
        const real = yield* Files.canonical({root: directory, path: '.'})
        expect(Option.map(argv, text => text.split('\n'))).toEqual(
          Option.some([
            'workflow',
            'code-review',
            '--profile',
            'local',
            '--continue',
            'r1',
            '--approval',
            `{"keep":["${BLOCKER}","${NICE}"],"edits":[{"id":"${BLOCKER}","body":"Use a + b."}],"event":"COMMENT"}`,
            '',
          ])
        )
        expect(results(context)).toEqual([
          [
            'code-review posted a review that comments, with 2 inline comments.',
            'Files:',
            `- ${real}/.operator/runs/r1/result.json`,
          ].join('\n'),
        ])
      }),
    }))

  test('runs nothing when the developer rejects the ask', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli('exit 0')
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls(DECIDED),
        })
        const {asked} = yield* converseAsked({
          opencode,
          directory,
          text: 'Post the review of run r1.',
          reply: 'reject',
          argv: fake.argv,
        })
        const ran = yield* Files.exists(fake.argv)
        expect(asked?.action).toBe(TOOL)
        expect(ran).toBe(false)
      }),
    }))

  test('sends a malformed decision back to the model, and runs nothing', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli('exit 0')
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls({run: '../up', keep: ['not-an-id'], event: 'MERGE'}),
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          text: 'Post it.',
        })
        const context = yield* opencode.sessions
          .context({sessionID})
          .pipe(Effect.orDie)
        const ran = yield* Files.exists(fake.argv)
        expect(results(context)[0]).toContain(
          `Invalid arguments for tool "${TOOL}"`
        )
        expect(ran).toBe(false)
      }),
    }))

  test('hands a failed run to the model with what the command printed', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli(
          'echo "The draft holds no finding cccccccccccc." >&2; exit 1'
        )
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls({run: 'r1', keep: ['cccccccccccc']}),
        })
        const {context} = yield* converseAsked({
          opencode,
          directory,
          text: 'Post it.',
          reply: 'once',
          argv: fake.argv,
        })
        expect(results(context)).toEqual([
          'operator workflow code-review exited with 1: The draft holds no finding cccccccccccc.',
        ])
      }),
    }))
})
