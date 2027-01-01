import type {Request, Response} from '../fixtures/opencode-server.ts'

import {describe, expect, test} from 'bun:test'
import {Effect, Schema} from 'effect'

import {offers} from '../fixtures/opencode-server.ts'
import {serveWorkflows} from '../fixtures/opencode-workflow-service.ts'
import {EffectTest} from '../lib/effect-test.ts'
import {Files} from '../lib/files.ts'
import {GitTest} from '../lib/git-test.ts'
import {OpencodeTest} from '../lib/opencode-test.ts'
import {PackageRoot} from '../lib/package-root.ts'
import {Subprocess} from '../lib/subprocess.ts'
import {CodeReview} from '../workflows/code-review.ts'

const TOOL = 'operator_code_review'
const TARGET = {_tag: 'WorkingTree'}
const DRIVER = 'operator-review-511-driver'
const VARIABLE = 'OPERATOR_REVIEW_511_BROWSER'
const STARTUP_FAILURE = 'Install the trusted review environment at'
const PREREQUISITE_FAILURE = `Run the project test in the development shell to get ${DRIVER}.`
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json))
const encodePayload = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

function respond(request: Request): Response {
  if (request.messages.some(message => message.role === 'tool'))
    return OpencodeTest.text('Done.', 'done')
  if (offers(request, TOOL))
    return OpencodeTest.toolCall('workflow', TOOL, {target: TARGET})
  const report = request.tools.find(tool => tool.name.endsWith('_report'))
  return report === undefined
    ? OpencodeTest.text('Title.', 'title')
    : OpencodeTest.toolCall('report', report.name, {findings: []})
}

const project = Effect.fnUntraced(function* () {
  const environment = yield* Files.tempFolder
  const command = `exec bash "${environment}/launch.bash" bash ./verify.bash`
  yield* Files.writeText({
    path: `${environment}/launch.bash`,
    text: [
      `if ! source "${environment}/environment.bash"; then`,
      `  echo "${STARTUP_FAILURE} ${environment}" >&2`,
      '  exit 71',
      'fi',
      'exec "$@"',
    ].join('\n'),
  })
  yield* Files.writeText({
    path: `${environment}/${DRIVER}`,
    text: '#!/usr/bin/env bash\nprintf "ready\\n"\n',
  })
  const settings = yield* encodeJson({gate: {commands: [command]}})
  const cwd = yield* GitTest.clone([
    'mkdir -p .github',
    `cat > .github/agent-review.json <<'SETTINGS'\n${settings}\nSETTINGS`,
    "cat > verify.bash <<'VERIFY'",
    'set -eu',
    `command -v ${DRIVER} >/dev/null || { echo "${PREREQUISITE_FAILURE}" >&2; exit 69; }`,
    `test "$(${DRIVER})" = ready`,
    `test "\${${VARIABLE}:-}" = chromium-fixture`,
    'test "$(cat subject.txt)" = reviewed',
    'VERIFY',
    'printf "base\\n" > subject.txt',
    'git add -A',
    'git commit -q -m base',
  ])
  yield* GitTest.shell({
    cwd,
    script: [
      `chmod +x "${environment}/${DRIVER}"`,
      'printf "reviewed\\n" > subject.txt',
      'printf \'{"gate":{"commands":["exit 99"]}}\\n\' > .github/agent-review.json',
      'printf "exit 98\\n" > environment.bash',
    ].join('\n'),
  })
  return {cwd, environment, command}
})

const service = serveWorkflows({
  respond,
  command: ['env', '-u', VARIABLE, 'bun', `${PackageRoot.path}/src/cli.ts`],
})

interface ToolInput {
  readonly cwd: string
  readonly client: Effect.Success<typeof service>['client']
}

const callTool = Effect.fnUntraced(function* (input: ToolInput) {
  const {cwd, client} = input
  const session = yield* Effect.promise(async () =>
    client.session.create({location: {directory: cwd}})
  )
  const sessionID = session.id
  yield* Effect.promise(async () =>
    client.session.prompt({sessionID, text: 'Review the working tree.'})
  )
  yield* Effect.promise(async () =>
    client.experimental.session.wait({sessionID})
  )
  const messages = yield* Effect.promise(async () =>
    client.session.context({sessionID})
  )
  const calls = messages.flatMap(message =>
    message.type === 'assistant'
      ? message.content.filter(
          part => part.type === 'tool' && part.name === TOOL
        )
      : []
  )
  expect(calls).toHaveLength(1)
  const [call] = calls
  return call?.type === 'tool' ? call.state : undefined
})

interface ReviewInput extends ToolInput {
  readonly cli: readonly string[]
  readonly entry: 'CLI' | 'OpenCode tool'
}

const review = Effect.fnUntraced(function* (input: ReviewInput) {
  const {entry, cwd, cli, client} = input
  if (entry === 'CLI') {
    const run = yield* Subprocess.run({
      cmd: [...cli, 'workflow', 'code-review'],
      cwd,
    })
    return {status: run.exitCode, summary: `${run.stdout}\n${run.stderr}`}
  }
  const state = yield* callTool({cwd, client})
  if (state?.status === 'error') {
    const payload = yield* encodePayload(state)
    return {
      status: 'error',
      summary: state.error.message,
      payload,
    }
  }
  if (state?.status === 'completed')
    return {
      status: 'completed',
      summary: state.content
        .map(item => (item.type === 'text' ? item.text : ''))
        .join('\n'),
    }
  return {status: state?.status, summary: ''}
})

const storedResult = Effect.fnUntraced(function* (summary: string) {
  const folder = /Run folder: (.+)/u.exec(summary)?.[1] ?? ''
  expect(folder).toContain('/.operator/runs/')
  const result = yield* Files.readJson({
    path: `${folder}/result.json`,
    schema: Schema.toCodecJson(CodeReview.result),
  }).pipe(Effect.flatMap(Effect.fromOption))
  const hasDraft = yield* Files.exists(`${folder}/review.md`)
  return {result, hasDraft, folder}
})

interface StopInput {
  readonly summary: string
  readonly command: string
  readonly exitCode: number
  readonly remedy: string
}

const assertStopped = Effect.fnUntraced(function* (input: StopInput) {
  const {summary, command, exitCode, remedy} = input
  expect(summary).toContain('stopped before any Reviewer')
  expect(summary).toContain('gate command')
  expect(summary).toContain(
    'entry 1 of `gate.commands` in `.github/agent-review.json` at the merge-base'
  )
  expect(summary).toContain('in the project’s intended environment')
  expect(summary).not.toContain(remedy)
  const stopped = yield* storedResult(summary)
  expect(stopped).toMatchObject({
    result: {
      _tag: 'Stopped',
      reason: {_tag: 'GateFailed', command, commandIndex: 1, exitCode},
    },
    hasDraft: false,
  })
  const {result, folder} = stopped
  if (result._tag !== 'Stopped' || result.reason._tag !== 'GateFailed')
    throw new Error('review did not stop at the gate')
  const artifact = `${folder}/gate-failure.log`
  expect(result.reason.diagnostics).toBe(artifact)
  expect(summary).toContain(artifact)
  expect(result.reason.output).not.toContain(remedy)
  const log = yield* Files.readText(artifact).pipe(
    Effect.flatMap(Effect.fromOption)
  )
  expect(log).toContain(remedy)
})

describe('code-review in a trusted project environment', () => {
  test.each(['CLI', 'OpenCode tool'] as const)(
    '%s stops on environment and prerequisite failures, then reaches review after repair',
    async entry =>
      EffectTest.runLive({
        effect: Effect.gen(function* () {
          const {cwd, environment, command} = yield* project()
          const {cli, client, requests} = yield* service
          const failedStatus = entry === 'CLI' ? 1 : 'error'
          const envPath = `${environment}/environment.bash`
          const launch = {entry, cwd, cli, client}

          const startup = yield* review(launch)
          expect(startup.status).toBe(failedStatus)
          expect(startup.payload ?? startup.summary).not.toContain(
            STARTUP_FAILURE
          )
          yield* assertStopped({
            summary: startup.summary,
            command,
            exitCode: 71,
            remedy: STARTUP_FAILURE,
          })

          yield* Files.writeText({
            path: envPath,
            text: `export ${VARIABLE}=chromium-fixture\n`,
          })
          const missing = yield* review(launch)
          expect(missing.status).toBe(failedStatus)
          expect(missing.payload ?? missing.summary).not.toContain(
            PREREQUISITE_FAILURE
          )
          yield* assertStopped({
            summary: missing.summary,
            command,
            exitCode: 69,
            remedy: PREREQUISITE_FAILURE,
          })
          const seen = yield* requests
          expect(
            seen.some(request =>
              request.tools.some(tool => tool.name.endsWith('_report'))
            )
          ).toBe(false)

          yield* Files.writeText({
            path: envPath,
            text: `export PATH="${environment}:$PATH"\nexport ${VARIABLE}=chromium-fixture\n`,
          })
          const healthy = yield* review(launch)
          expect(healthy.status).toBe(entry === 'CLI' ? 0 : 'completed')
          expect(healthy.summary).toContain('from 5 of 5 Reviewers')
          const healthyRun = yield* storedResult(healthy.summary)
          expect(healthyRun).toMatchObject({
            result: {
              _tag: 'AwaitingApproval',
              draft: {completed: 5, planned: 5},
            },
            hasDraft: true,
          })
        }),
      })
  )
})
