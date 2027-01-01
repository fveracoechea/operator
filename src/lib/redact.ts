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
const SENSITIVE_NAME = `\\b(?=[A-Za-z_])\\w*(?:${SECRET_NAME.source})\\w*`
const SENSITIVE_ASSIGNMENT = new RegExp(
  `(${SENSITIVE_NAME}[ \\t]*=[ \\t]*)[^\\n]*`,
  'giu'
)
const SENSITIVE_HINT = new RegExp(`${SENSITIVE_NAME}(?=[ \\t]*(?:=|$))`, 'iu')
const SHELL_EXPORT = '(?:export[ \\t]+|declare[ \\t]+-x[ \\t]+)?'
const ENV_LINE_PREFIX = `^[ \\t]*${SHELL_EXPORT}[A-Za-z_][\\w.-]*[ \\t]*`
const ENV_LINE = new RegExp(`${ENV_LINE_PREFIX}=`, 'mu')
const ENV_NAME = new RegExp(`${ENV_LINE_PREFIX}$`, 'u')
const ENV_PREFIX_LIMIT = 256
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

function environmentOutput() {
  let prefix = ''
  return (chunk: string) => {
    const text = prefix + chunk
    if (ENV_LINE.test(text)) return true
    const line = text.slice(text.lastIndexOf('\n') + 1)
    if (line.length <= ENV_PREFIX_LIMIT) prefix = line
    else if (line.trim() === '') prefix = ''
    else if (ENV_NAME.test(line)) prefix = line === line.trimEnd() ? '_' : '_ '
    else prefix = '-'
    return false
  }
}

interface DiagnosticInput extends TextInput {
  readonly assignments: RegExp
}

function diagnosticText(input: DiagnosticInput) {
  const {text, secrets, assignments} = input
  const literals = secrets
    .filter(secret => secret !== '')
    .toSorted((first, second) => second.length - first.length)
    .map(secret => RegExp.escape(secret))
  const protectedText = CREDENTIALS.reduce(
    (redacted, pattern) => redacted.replaceAll(pattern, REDACTED),
    text
  )
    .replace(KEY_END, REDACTED)
    .replace(KEY_BEGIN, REDACTED)
    .replaceAll(assignments, `$1${REDACTED}`)
  if (literals.length === 0) return protectedText
  return protectedText.replaceAll(
    new RegExp(literals.join('|'), 'gu'),
    REDACTED
  )
}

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
  diagnosticSecrets: (env: Readonly<Record<string, string | undefined>>) =>
    Object.entries(env).flatMap(([name, value]) =>
      value !== undefined &&
      (value.length >= MIN_SECRET || value.includes('\n')) &&
      SECRET_NAME.test(name)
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
    diagnosticText({...input, assignments: SENSITIVE_ASSIGNMENT}),
  command: (input: TextInput) =>
    diagnosticText({...input, assignments: ENV_ASSIGNMENT}),
  environmentOutput,
  keyBoundary: (text: string) =>
    text.includes(PEM_BEGIN) || text.includes(PEM_END),
  mayContainCredentials: (input: TextInput) => {
    const {text, secrets} = input
    return (
      SENSITIVE_HINT.test(text) ||
      TOKEN_PARTS.some(([prefix]) => prefix.test(text)) ||
      secrets.some(secret => secret !== '' && text.includes(secret))
    )
  },
}
