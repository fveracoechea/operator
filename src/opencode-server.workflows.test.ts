import type {Request, Response} from './fixtures/opencode-server.ts'
import type {SessionMessage} from '@opencode/sdk/effect'

import {AbsolutePath, Location} from '@opencode/sdk/effect'
import {describe, expect, test} from 'bun:test'
import {Effect, Option, Schedule, Schema} from 'effect'

import {converse, offers, project, serve} from './fixtures/opencode-server.ts'
import {EffectTest} from './lib/effect-test.ts'
import {Files} from './lib/files.ts'
import {OpencodeTest} from './lib/opencode-test.ts'
import {Subprocess} from './lib/subprocess.ts'

const TOOL = 'operator_comment_cleanup'

/** The build agent's side: one call of the tool, then a plain answer. */
function calls(input: unknown) {
  let turn = 0
  return (request: Request): Response => {
    if (!offers(request, TOOL)) return OpencodeTest.text('title', 'title')
    turn += 1
    return turn === 1
      ? OpencodeTest.toolCall('call-cleanup', TOOL, input)
      : OpencodeTest.text('Done.', `done-${turn}`)
  }
}

const SWEEP_README = {target: {_tag: 'Paths', paths: ['README.md']}}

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

const Parameters = Schema.Struct({
  properties: Schema.Record(Schema.String, Schema.Unknown),
})

const Stored = Schema.Struct({deliver: Schema.String}).pipe(
  Schema.fromJsonString
)

/**
 * A stand-in for `operator`, which writes its pid to `pid` beside itself and
 * runs `body`.
 */
const fakeCli = Effect.fn('OpencodeServerTest.fakeCli')(function* (
  body: string
) {
  const bin = yield* Files.tempFolder
  yield* Files.writeText({
    path: `${bin}/operator`,
    text: `echo $$ > "$(dirname "$0")/pid"\n${body}\n`,
  })
  return {cli: ['bash', `${bin}/operator`], pid: `${bin}/pid`}
})

describe('the server part registers one tool per Workflow', () => {
  test.each([
    [TOOL, 'Delete the comments Comment Sicko judges unneeded'],
    [
      'operator_code_review',
      'Review the working tree or a pull request with the five Reviewers, write the draft Review, and post it once approved',
    ],
    [
      'operator_adr_review',
      'Review the ADRs the working tree or a pull request changes against trusted ADR guidance, with the adr-critic, and in CI publish the verdict',
    ],
  ])(
    'offers %s with its Workflow input Schema as the parameters, less what only CI or a terminal sets',
    async (name, summary) =>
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
            .find(entry => entry.name === name)
          const parameters =
            tool !== undefined && 'inputSchema' in tool
              ? Schema.decodeUnknownOption(Parameters)(tool.inputSchema)
              : Option.none()
          expect(tool?.description).toStartWith(`${summary}. `)
          expect(
            Option.map(parameters, ({properties}) => Object.keys(properties))
          ).toEqual(Option.some(['target']))
        }),
      })
  )

  test('offers operator_rule_changes with no parameters, since it reads the session project', async () =>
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
          .find(entry => entry.name === 'operator_rule_changes')
        const parameters =
          tool !== undefined && 'inputSchema' in tool
            ? Schema.decodeUnknownOption(Parameters)(tool.inputSchema)
            : Option.none()
        expect(tool?.description).toStartWith(
          'Sort the rules each oxlint release after the reviewed version changed into four lists, up to the installed oxlint. '
        )
        expect(tool).toBeDefined()
        expect(
          Option.match(parameters, {
            onNone: () => [],
            onSome: ({properties}) => Object.keys(properties),
          })
        ).toEqual([])
      }),
    }))

  test('runs operator workflow comment-cleanup on the project with deliver return, and returns the summary and the run files, not the result', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const {opencode} = yield* serve({
          directory,
          respond: calls(SWEEP_README),
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          text: 'Clean up the comments in README.md.',
        })
        const context = yield* opencode.sessions
          .context({sessionID})
          .pipe(Effect.orDie)
        const [reply = ''] = results(context)
        const folder = /Run folder: (\S+)/u.exec(reply)?.[1] ?? ''
        const stored = yield* Files.readText(`${folder}/input.json`).pipe(
          Effect.flatMap(Effect.fromOption),
          Effect.flatMap(Schema.decodeUnknownEffect(Stored))
        )
        const diff = yield* Subprocess.run({
          cmd: ['git', 'status', '--porcelain'],
          cwd: directory,
        })
        expect(reply).toStartWith(
          'comment-cleanup deleted 0 comments (0 -> 0 comment lines in 0 files), skipped 0 and flagged 0 symbols; the patch is in patch.diff.'
        )
        const real = yield* Files.canonical({root: directory, path: '.'})
        expect(folder).toStartWith(`${real}/.operator/runs/`)
        for (const file of ['flags.md', 'input.json', 'patch.diff'])
          expect(reply).toContain(`${folder}/${file}`)
        expect(reply).toContain(`${folder}/result.json`)
        expect(reply).not.toContain('"judged"')
        expect(stored.deliver).toBe('return')
        expect(diff.stdout).toBe('')
      }),
    }))

  test('sends a malformed input back to the model, and runs nothing', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli('exit 0')
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls({target: {_tag: 'Everything'}}),
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          text: 'Clean up everything.',
        })
        const context = yield* opencode.sessions
          .context({sessionID})
          .pipe(Effect.orDie)
        const ran = yield* Files.exists(fake.pid)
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
          'echo "error: nothing to sweep" >&2; exit 1'
        )
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls(SWEEP_README),
        })
        const sessionID = yield* converse({
          opencode,
          directory,
          text: 'Clean up README.md.',
        })
        const context = yield* opencode.sessions
          .context({sessionID})
          .pipe(Effect.orDie)
        expect(results(context)).toEqual([
          'operator workflow comment-cleanup exited with 1: error: nothing to sweep',
        ])
      }),
    }))

  test('stopping the conversation kills the spawned run', async () =>
    EffectTest.runLive({
      effect: Effect.gen(function* () {
        const directory = yield* project()
        const fake = yield* fakeCli('exec sleep 60')
        const {opencode} = yield* serve({
          directory,
          cli: fake.cli,
          respond: calls(SWEEP_README),
        })
        const session = yield* opencode.sessions
          .create({
            location: Location.Ref.make({
              directory: AbsolutePath.make(directory),
            }),
            title: 'test',
          })
          .pipe(Effect.orDie)
        yield* opencode.sessions
          .prompt({sessionID: session.id, text: 'Clean up README.md.'})
          .pipe(Effect.orDie)
        const pid = yield* Files.readText(fake.pid).pipe(
          Effect.flatMap(Effect.fromOption),
          Effect.retry({times: 400, schedule: Schedule.spaced('25 millis')}),
          Effect.map(text => text.trim())
        )
        const alive = Effect.map(
          Subprocess.run({cmd: ['kill', '-0', pid]}),
          probe => probe.exitCode === 0
        )
        const running = yield* alive
        yield* opencode.sessions
          .interrupt({sessionID: session.id})
          .pipe(Effect.orDie)
        const stopped = yield* alive.pipe(
          Effect.repeat({
            until: isAlive => !isAlive,
            schedule: Schedule.spaced('50 millis'),
          }),
          Effect.timeoutOption('10 seconds')
        )
        expect({running, stopped}).toEqual({
          running: true,
          stopped: Option.some(false),
        })
      }),
    }))
})
