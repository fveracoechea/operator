import {Effect, Schema} from 'effect'

import {FindingId} from './schemas.ts'

/** A finding with the code its anchor covers at the reviewed commit. */
export interface AnchoredFinding {
  readonly file: string
  readonly line: number
  readonly category: string
  readonly anchor: readonly string[]
}

export type Fingerprinted<F extends AnchoredFinding> = F & {
  readonly fingerprint: FindingId
}

const FINGERPRINT_LENGTH = 12

const IdentityJson = Schema.fromJsonString(
  Schema.Tuple([Schema.String, Schema.String, Schema.String])
)

/**
 * Keys on which code was flagged, never on the line or the model's prose, and
 * normalises whitespace so a reformat keeps the thread.
 */
const identity = Effect.fnUntraced(function* (finding: AnchoredFinding) {
  const code = finding.anchor
    .map(line => line.trim().replaceAll(/\s+/gu, ' '))
    .filter(line => line !== '')
    .join('\n')
  return yield* Schema.encodeEffect(IdentityJson)([
    finding.file,
    finding.category,
    code,
  ]).pipe(Effect.orDie)
})

function digest(key: string) {
  return FindingId.make(
    new Bun.CryptoHasher('sha256')
      .update(key)
      .digest('hex')
      .slice(0, FINGERPRINT_LENGTH)
  )
}

/**
 * Tells twins in one file apart by their order among themselves by line, which
 * stays stable while the lines around them drift.
 */
export const withFingerprints = Effect.fn('Review.withFingerprints')(function* <
  F extends AnchoredFinding,
>(findings: readonly F[]) {
  const counts = new Map<string, number>()
  const fingerprinted: Fingerprinted<F>[] = []
  for (const finding of findings.toSorted((a, b) => a.line - b.line)) {
    const key = yield* identity(finding)
    const ordinal = counts.get(key) ?? 0
    counts.set(key, ordinal + 1)
    fingerprinted.push({...finding, fingerprint: digest(`${key}#${ordinal}`)})
  }
  return fingerprinted
})
