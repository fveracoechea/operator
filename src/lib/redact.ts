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

const SECRET_NAME =
  /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH|URL|DSN|PASS(?:WD|PHRASE)/iu
const ENV_ASSIGNMENT = /(\b[A-Za-z_]\w*[ \t]*=[ \t]*)[^\n]*/gu
const PEM_BEGIN = '-----BEGIN '
const PEM_END = '-----END '
const PRIVATE_KEY_LABEL = '[A-Z ]*PRIVATE KEY-----'
const KEY_BEGIN = new RegExp(`${PEM_BEGIN}${PRIVATE_KEY_LABEL}[\\s\\S]*`, 'u')
const KEY_END = new RegExp(`^[\\s\\S]*?${PEM_END}${PRIVATE_KEY_LABEL}`, 'u')

/**
 * Anthropic keys, GitHub tokens of every kind, JSON web tokens, AWS access
 * keys, Slack, Google and npm tokens, and PEM private keys.
 */
const TOKEN_PARTS = [
  [/sk-ant-/u, /[\w-]+/u],
  [/gh[opsur]_/u, /[A-Za-z0-9]{20,}/u],
  [/github_pat_/u, /\w+/u],
  [/eyJ/u, /[\w-]+\.eyJ[\w-]+\.[\w-]+/u],
  [/\b(?:AKIA|ASIA)/u, /[A-Z0-9]{16}\b/u],
  [/xox[abposr]-/u, /[\w-]+/u],
  [/AIza/u, /[\w-]{35}/u],
  [/npm_/u, /[A-Za-z0-9]{36}/u],
] as const
const CREDENTIALS = [
  ...TOKEN_PARTS.map(
    ([prefix, rest]) => new RegExp(prefix.source + rest.source, 'gu')
  ),
  new RegExp(
    `${PEM_BEGIN}${PRIVATE_KEY_LABEL}[\\s\\S]*?${PEM_END}${PRIVATE_KEY_LABEL}`,
    'gu'
  ),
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
  diagnostic: (input: TextInput) =>
    Redact.text(input)
      .replace(KEY_END, REDACTED)
      .replace(KEY_BEGIN, REDACTED)
      .replaceAll(ENV_ASSIGNMENT, `$1${REDACTED}`),
  keyBoundary: (text: string) =>
    text.includes(PEM_BEGIN) || text.includes(PEM_END),
  mayContainCredentials: (input: TextInput) => {
    const {text, secrets} = input
    return (
      text.includes('=') ||
      TOKEN_PARTS.some(([prefix]) => prefix.test(text)) ||
      secrets.some(secret => secret !== '' && text.includes(secret))
    )
  },
}
