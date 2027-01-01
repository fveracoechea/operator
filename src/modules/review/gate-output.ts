import type {PipedChild} from '../../lib/subprocess.ts'
import type {Duration} from 'effect'

import {Effect, Fiber, Option, Scope, Stream} from 'effect'

import {Redact} from '../../lib/redact.ts'
import {Subprocess} from '../../lib/subprocess.ts'

const WINDOW_BYTES = 16 * 1024
const PREVIEW_CHARS = 2048
const LF = 10
const TRUNCATED = '[output truncated]'
const OMITTED = '[output omitted: possible private key across excerpts]'
const ENV_OMITTED = '[output omitted: possible environment dump]'
const UNSAFE_CONTROLS = /[\p{Cc}\p{Cf}]/gu
const decoder = new TextDecoder()

function stripControls(text: string) {
  return Bun.stripANSI(text).replaceAll(UNSAFE_CONTROLS, char =>
    char === '\n' || char === '\t' ? char : ''
  )
}

function safeText(input: Parameters<typeof Redact.diagnostic>[0]) {
  const {text, secrets} = input
  return Redact.diagnostic({
    text: stripControls(text),
    secrets,
  })
}

function displayCommand(input: Parameters<typeof Redact.diagnostic>[0]) {
  const text = Redact.command({
    ...input,
    text: stripControls(input.text),
  }).replaceAll('\n', '\\n')
  return text.length > PREVIEW_CHARS
    ? `${text.slice(0, PREVIEW_CHARS)} ${TRUNCATED}`
    : text
}

interface Excerpts {
  readonly first: string
  readonly last?: string
}

function streamWindow(secrets: readonly string[]) {
  const head = new Uint8Array(WINDOW_BYTES)
  const tail = new Uint8Array(WINDOW_BYTES)
  const scan = new TextDecoder()
  const environmentOutput = Redact.environmentOutput()
  const overlap = Math.max(64, ...secrets.map(secret => secret.length))
  let headSize = 0
  let tailSize = 0
  let next = 0
  let previous = ''
  let possibleKey = false
  let possibleCredentials = false
  let possibleEnvironment = false

  return {
    append: (chunk: Uint8Array) => {
      const decoded = scan.decode(chunk, {stream: true})
      const raw = previous + decoded
      const text = stripControls(raw)
      possibleEnvironment ||= environmentOutput(stripControls(decoded))
      possibleKey ||= Redact.keyBoundary(text)
      possibleCredentials ||= Redact.mayContainCredentials({text, secrets})
      previous = raw.slice(-overlap)
      const prefix = chunk.subarray(0, WINDOW_BYTES - headSize)
      head.set(prefix, headSize)
      headSize += prefix.length
      const rest = chunk.subarray(prefix.length)
      tailSize += rest.length
      const latest = rest.subarray(-WINDOW_BYTES)
      const first = latest.subarray(0, WINDOW_BYTES - next)
      tail.set(first, next)
      tail.set(latest.subarray(first.length))
      next = (next + latest.length) % WINDOW_BYTES
    },
    excerpts(): Excerpts {
      if (possibleEnvironment) return {first: ENV_OMITTED}
      if (tailSize <= WINDOW_BYTES) {
        const whole = new Uint8Array(headSize + tailSize)
        whole.set(head.subarray(0, headSize))
        whole.set(tail.subarray(0, tailSize), headSize)
        return {first: safeText({text: decoder.decode(whole), secrets})}
      }

      if (possibleKey) return {first: OMITTED, last: ''}
      const orderedTail = new Uint8Array(WINDOW_BYTES)
      orderedTail.set(tail.subarray(next))
      orderedTail.set(tail.subarray(0, next), WINDOW_BYTES - next)
      const firstLineEnd = orderedTail.indexOf(LF)
      const headLineEnd = head.lastIndexOf(LF)
      return {
        first: safeText({
          text: decoder.decode(
            headLineEnd === -1 && !possibleCredentials
              ? head
              : head.subarray(0, headLineEnd + 1)
          ),
          secrets,
        }),
        last: safeText({
          text: decoder.decode(
            !possibleCredentials &&
              (firstLineEnd === -1 || firstLineEnd === WINDOW_BYTES - 1)
              ? orderedTail
              : orderedTail.subarray(
                  firstLineEnd === -1 ? WINDOW_BYTES : firstLineEnd + 1
                )
          ),
          secrets,
        }),
      }
    },
  }
}

interface DrainInput {
  readonly stream: ReadableStream<Uint8Array>
  readonly append: (chunk: Uint8Array) => void
}

function drain(input: DrainInput) {
  const {stream, append} = input
  return Stream.fromReadableStream({
    evaluate: () => stream,
    onError: error => error,
  }).pipe(
    Stream.runForEach(chunk =>
      Effect.sync(() => {
        append(chunk)
      })
    ),
    Effect.orDie
  )
}

function joined(input: Required<Excerpts>) {
  const {first, last} = input
  return `${first}${first === '' || first.endsWith('\n') ? '' : '\n'}${TRUNCATED}\n${last}`
}

function excerptText(stream: Excerpts) {
  return stream.last === undefined
    ? stream.first
    : joined({first: stream.first, last: stream.last})
}

interface ObserveInput {
  readonly child: PipedChild
  readonly timeout: Duration.Duration
}

export const openGateOutput = Effect.fnUntraced(function* (
  secrets: readonly string[]
) {
  const stdout = streamWindow(secrets)
  const stderr = streamWindow(secrets)
  const pipeScope = yield* Scope.Scope

  const observe = Effect.fnUntraced(function* (input: ObserveInput) {
    const {child, timeout} = input
    const output = yield* Effect.all(
      [
        drain({stream: child.stdout, append: stdout.append}),
        drain({stream: child.stderr, append: stderr.append}),
      ],
      {concurrency: 'unbounded'}
    ).pipe(Effect.forkIn(pipeScope))
    const outcome = yield* Effect.gen(function* () {
      const exitCode = yield* Effect.promise(() => child.exited)
      const drained = yield* Fiber.join(output).pipe(
        Effect.timeoutOption('250 millis')
      )
      return {exitCode, drained: Option.isSome(drained)}
    }).pipe(Effect.timeoutOption(timeout))
    return Option.getOrElse(outcome, () => ({
      exitCode: child.exitCode ?? undefined,
      drained: false,
    }))
  })

  return {
    observe,
    report: () => {
      const out = stdout.excerpts()
      const err = stderr.excerpts()
      return {
        truncated: out.last !== undefined || err.last !== undefined,
        log: `--- stdout ---\n${excerptText(out)}\n--- stderr ---\n${excerptText(err)}\n`,
      }
    },
  }
})

interface CaptureInput {
  readonly command: string
  readonly cwd: string
  readonly timeout: Duration.Duration
}

export const runGateCommand = Effect.fnUntraced(function* (
  input: CaptureInput
) {
  const {command, cwd, timeout} = input
  const process = {cmd: ['bash', '-c', command], cwd}
  const secrets = Subprocess.secrets(process).flatMap(secret => {
    const plain = stripControls(secret)
    return plain.includes('\n') ? [plain, ...plain.split('\n')] : [plain]
  })
  const output = yield* openGateOutput(secrets)
  const completion = yield* Subprocess.withChild({
    ...process,
    processGroup: true,
    consume: child => output.observe({child, timeout}),
  }).pipe(Effect.catchTag('Subprocess.SpawnFailed', () => Effect.undefined))
  const exitCode = completion?.exitCode
  if (exitCode === 0) return undefined

  const {log, truncated} = output.report()
  return {
    command: displayCommand({text: command, secrets}),
    exitCode,
    started: completion !== undefined,
    truncated: completion !== undefined && (!completion.drained || truncated),
    log,
  }
}, Effect.scoped)
