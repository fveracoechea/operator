export interface TextInput {
  readonly text: string
  readonly secrets: readonly string[]
}

const REDACTED = '[redacted]'

/**
 * A shorter value is a flag such as `HAS_API_KEY=true`, and redacting it would
 * mangle ordinary words.
 */
const MIN_SECRET = 8

const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/iu

/**
 * Anthropic keys, GitHub tokens of every kind, JSON web tokens, AWS access
 * keys, Slack, Google and npm tokens, and PEM private keys.
 */
const CREDENTIALS = [
  /sk-ant-[\w-]+/gu,
  /gh[opsur]_[A-Za-z0-9]{20,}/gu,
  /github_pat_\w+/gu,
  /eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/gu,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu,
  /xox[abposr]-[\w-]+/gu,
  /AIza[\w-]{35}/gu,
  /npm_[A-Za-z0-9]{36}/gu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu,
]

/**
 * Keeps secrets out of what operator writes to disk, such as a session's event
 * log.
 */
export const Redact = {
  secrets: (env: Readonly<Record<string, string | undefined>>) =>
    Object.entries(env).flatMap(([name, value]) =>
      SECRET_NAME.test(name) &&
      value !== undefined &&
      value.length >= MIN_SECRET
        ? [value]
        : []
    ),
  text: (input: TextInput) => {
    const {text, secrets} = input
    const longestFirst = secrets
      .filter(secret => secret.length >= MIN_SECRET)
      .toSorted((a, b) => b.length - a.length)
    const named = longestFirst.reduce(
      (redacted, secret) => redacted.replaceAll(secret, REDACTED),
      text
    )
    return CREDENTIALS.reduce(
      (redacted, pattern) => redacted.replaceAll(pattern, REDACTED),
      named
    )
  },
}
