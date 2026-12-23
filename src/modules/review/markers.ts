import type {Sha} from '../git/main.ts'

import {Effect, Option, Schema} from 'effect'

import {
  Answer,
  AnswerKind,
  FindingMarker,
  RefusalMarker,
  RoundMarker,
} from './schemas.ts'

/** The marker that ends each of the poster's replies in a finding thread. */
export const REPLY_MARKER = '<!-- agent-review:reply -->'

/** A blocker's answer, which a coding agent writes anywhere in its reply. */
const ANSWER = new RegExp(
  String.raw`<!-- agent-review:answer (${AnswerKind.literals.join('|')})(?: ([0-9a-f]{7,40}))? -->`,
  'u'
)

const REFUSAL_DIGEST_LENGTH = 16

interface EnvelopeInput {
  readonly kind: string
  readonly json: string
}

/**
 * Escapes `>`, which only occurs inside a JSON string, so a title never closes
 * the HTML comment early.
 */
function envelope(input: EnvelopeInput) {
  const {kind, json} = input
  return `<!-- agent-review:${kind} ${json.replaceAll('>', '\\u003e')} -->`
}

const RoundJson = Schema.fromJsonString(RoundMarker)
const FindingJson = Schema.fromJsonString(FindingMarker)
const RefusalJson = Schema.fromJsonString(RefusalMarker)

interface ReadInput<A> {
  readonly kind: string
  readonly decode: (json: string) => Option.Option<A>
  readonly body: string
}

/** Reads the marker only at the end of a body, where the poster writes it. */
function read<A>(input: ReadInput<A>) {
  const {kind, decode, body} = input
  const json = new RegExp(
    String.raw`<!-- agent-review:${kind} (\{.*\}) -->\s*$`,
    'u'
  ).exec(body)?.[1]
  return json === undefined ? Option.none<A>() : decode(json)
}

const decodeRound = Schema.decodeOption(RoundJson)
const decodeFinding = Schema.decodeOption(FindingJson)
const decodeRefusal = Schema.decodeOption(RefusalJson)

export const roundMarker = Effect.fn('Review.roundMarker')(function* (
  marker: RoundMarker
) {
  const json = yield* Schema.encodeEffect(RoundJson)(marker).pipe(Effect.orDie)
  return envelope({kind: 'round', json})
})

export function readRoundMarker(body: string) {
  return read({kind: 'round', decode: decodeRound, body})
}

export const findingMarker = Effect.fn('Review.findingMarker')(function* (
  marker: FindingMarker
) {
  const json = yield* Schema.encodeEffect(FindingJson)(marker).pipe(
    Effect.orDie
  )
  return envelope({kind: 'finding', json})
})

export function readFindingMarker(body: string) {
  return read({kind: 'finding', decode: decodeFinding, body})
}

export interface RefusalMarkerInput {
  readonly commit: Sha
  readonly message: string
}

export const refusalMarker = Effect.fn('Review.refusalMarker')(function* (
  input: RefusalMarkerInput
) {
  const {commit, message} = input
  const digest = new Bun.CryptoHasher('sha256')
    .update(message)
    .digest('hex')
    .slice(0, REFUSAL_DIGEST_LENGTH)
  const json = yield* Schema.encodeEffect(RefusalJson)({commit, digest}).pipe(
    Effect.orDie
  )
  return envelope({kind: 'refusal', json})
})

export function readRefusalMarker(body: string) {
  return read({kind: 'refusal', decode: decodeRefusal, body})
}

export type AnswerMarkerInput = Omit<Answer, 'text'>

export function answerMarker(answer: AnswerMarkerInput) {
  const {kind, commit} = answer
  return `<!-- agent-review:answer ${kind}${commit === undefined ? '' : ` ${commit}`} -->`
}

export function readAnswer(body: string) {
  const match = ANSWER.exec(body)
  if (match === null) return Option.none<Answer>()
  const [marker, kind, commit] = match
  return Schema.decodeUnknownOption(Answer)({
    kind,
    ...(commit !== undefined && {commit}),
    text: body.replace(marker, '').trim(),
  })
}
