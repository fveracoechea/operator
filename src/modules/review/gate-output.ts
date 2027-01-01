import type {RunInput} from '../../lib/subprocess.ts'
import type {Duration} from 'effect'

import {Effect, Option, Stream} from 'effect'

import {Redact} from '../../lib/redact.ts'
import {Subprocess} from '../../lib/subprocess.ts'

const WINDOW_BYTES = 16 * 1024
const PREVIEW_CHARS = 2048
const LF = 10
const TRUNCATED = '[output truncated]'
const UNSAFE_CONTROLS = /[\p{Cc}\p{Cf}]/gu
const CREDENTIAL_ASSIGNMENT =
  /\b(\w{0,128}(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)\w{0,128}[ \t]*=[ \t]*)[^\n]*/giu
const UNCLOSED_PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*/u
const UNOPENED_PRIVATE_KEY = /^[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/u
const decoder = new TextDecoder()

function stripControls(text: string) {
  return Bun.stripANSI(text).replaceAll(UNSAFE_CONTROLS, char =>
    char === '\n' || char === '\t' ? char : ''
  )
}

function safeText(text: string, secrets: readonly string[]) {
  return Redact.text({
    text: stripControls(text),
    secrets,
  })
    .replace(UNOPENED_PRIVATE_KEY, '[redacted]')
    .replace(UNCLOSED_PRIVATE_KEY, '[redacted]')
    .replaceAll(CREDENTIAL_ASSIGNMENT, '$1[redacted]')
}

function displayCommand(command: string, secrets: readonly string[]) {
  const text = safeText(command, secrets).replaceAll('\n', '\\n')
  return text.length > PREVIEW_CHARS
    ? `${text.slice(0, PREVIEW_CHARS)} ${TRUNCATED}`
    : text
}

interface Excerpts {
  readonly first: string
  readonly last?: string
}

function streamWindow() {
  const head = new Uint8Array(WINDOW_BYTES)
  const tail = new Uint8Array(WINDOW_BYTES)
  let headSize = 0
  let tailSize = 0
  let next = 0

  return {
    append: (chunk: Uint8Array) => {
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
    excerpts(secrets: readonly string[]): Excerpts {
      if (tailSize <= WINDOW_BYTES) {
        const whole = new Uint8Array(headSize + tailSize)
        whole.set(head.subarray(0, headSize))
        whole.set(tail.subarray(0, tailSize), headSize)
        return {first: safeText(decoder.decode(whole), secrets)}
      }

      const orderedTail = new Uint8Array(WINDOW_BYTES)
      orderedTail.set(tail.subarray(next))
      orderedTail.set(tail.subarray(0, next), WINDOW_BYTES - next)
      const firstLineEnd = orderedTail.indexOf(LF)
      return {
        first: safeText(
          decoder.decode(head.subarray(0, head.lastIndexOf(LF) + 1)),
          secrets
        ),
        last:
          firstLineEnd === -1
            ? ''
            : safeText(
                decoder.decode(orderedTail.subarray(firstLineEnd + 1)),
                secrets
              ),
      }
    },
  }
}

function drain(
  stream: ReadableStream<Uint8Array>,
  append: (chunk: Uint8Array) => void
) {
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

function joined(first: string, last: string) {
  return `${first}${first === '' || first.endsWith('\n') ? '' : '\n'}${TRUNCATED}\n${last}`
}

function previewTruncated(excerpts: Excerpts) {
  return excerpts.last !== undefined || excerpts.first.length > PREVIEW_CHARS
}

function preview(excerpts: Excerpts) {
  const {first, last} = excerpts
  if (!previewTruncated(excerpts)) return first
  const head = first.slice(0, PREVIEW_CHARS / 2)
  const tail = (last ?? first).slice(-PREVIEW_CHARS / 2)
  return joined(head, tail)
}

function excerptText(stream: Excerpts) {
  return stream.last === undefined
    ? stream.first
    : joined(stream.first, stream.last)
}

interface CaptureInput {
  readonly command: string
  readonly process: RunInput
  readonly timeout: Duration.Duration
}

export const runGateCommand = Effect.fnUntraced(function* (
  input: CaptureInput
) {
  const {command, process, timeout} = input
  const stdout = streamWindow()
  const stderr = streamWindow()
  const exit = yield* Subprocess.withChild(process, child =>
    Effect.all(
      [
        Effect.promise(() => child.exited),
        drain(child.stdout, stdout.append),
        drain(child.stderr, stderr.append),
      ],
      {concurrency: 'unbounded'}
    )
  ).pipe(
    Effect.map(([code]) => code),
    Effect.timeoutOption(timeout)
  )
  const exitCode = Option.getOrUndefined(exit)
  if (exitCode === 0) return undefined

  const secrets = Subprocess.secrets(process).flatMap(secret => {
    const plain = stripControls(secret)
    return plain.includes('\n') ? [plain, ...plain.split('\n')] : [plain]
  })
  const out = stdout.excerpts(secrets)
  const err = stderr.excerpts(secrets)
  const output = preview(out) + preview(err)
  return {
    command: displayCommand(command, secrets),
    exitCode,
    output,
    truncated: previewTruncated(out) || previewTruncated(err),
    log: `--- stdout ---\n${excerptText(out)}\n--- stderr ---\n${excerptText(err)}\n`,
  }
})
