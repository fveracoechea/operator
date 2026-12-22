const NO_FLAGS: ReadonlySet<string> = new Set()

/**
 * A wrapper or a shell keyword that stands before the program a shell runs,
 * with the flags of its own whose next word is not that program.
 */
const PREFIXES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['time', NO_FLAGS],
  ['env', new Set(['-u', '--unset', '-C', '--chdir'])],
  ['sudo', new Set(['-u', '--user', '-g', '--group', '-p', '--prompt'])],
  ['command', new Set(['-v', '-V'])],
  ['exec', new Set(['-a'])],
  ['nohup', NO_FLAGS],
  ['nice', new Set(['-n', '--adjustment'])],
  ['timeout', new Set(['-s', '--signal', '-k', '--kill-after'])],
  ['if', NO_FLAGS],
  ['then', NO_FLAGS],
  ['elif', NO_FLAGS],
  ['else', NO_FLAGS],
  ['while', NO_FLAGS],
  ['until', NO_FLAGS],
  ['do', NO_FLAGS],
  ['{', NO_FLAGS],
  ['!', NO_FLAGS],
])

/** The time `timeout` takes before its program, such as `60` or `1.5m`. */
const DURATION = /^\d+(?:\.\d+)?[smhd]?$/u

/** A shell whose `-c <string>` argument is itself a command to inspect. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash'])

const SEPARATORS = new Set([';', '|', '&', '(', ')', '`'])

/** `<<<` is a here-string, which reads the next word and no later line. */
const HEREDOC = /^<<-?(?!<)/u

const DASH_C = /^-[a-z]*c[a-z]*$/iu

function isNotProgram(word: string) {
  return word.includes('=') || PREFIXES.has(word) || word.startsWith('-')
}

/** A program as its bare name: no folder, no `@version`. */
function leaf(word: string) {
  return word.slice(word.lastIndexOf('/') + 1).split('@')[0] ?? ''
}

/**
 * Reads a command into pipeline segments of words, where in double quotes only
 * a backslash escapes the next character.
 */
class Reader {
  readonly out: string[][] = []
  private segment: string[] = []
  private word: string | null = null
  private terminatorNext = false
  private readonly terminators: string[] = []
  private index = 0

  constructor(private readonly command: string) {}

  read() {
    while (this.index < this.command.length) this.step(this.next())
    this.endSegment()
    return this.out
  }

  private next() {
    return this.command[this.index++] ?? ''
  }

  private step(char: string) {
    if (char === '"' || char === "'") this.append(this.quoted(char))
    else if (char === '\\') this.append(this.next())
    else if (char === '#' && this.word === null) this.skipComment()
    else if (char === '\n') {
      this.endSegment()
      this.skipHeredocs()
    } else if (SEPARATORS.has(char)) this.endSegment()
    else if (char === ' ' || char === '\t') this.endWord()
    else this.append(char)
  }

  private append(text: string) {
    this.word = (this.word ?? '') + text
  }

  private quoted(quote: string) {
    let text = ''
    while (this.index < this.command.length) {
      const char = this.next()
      if (char === quote) break
      text += char === '\\' && quote === '"' ? this.next() : char
    }
    return text
  }

  private skipComment() {
    const end = this.command.indexOf('\n', this.index)
    this.index = end === -1 ? this.command.length : end
  }

  private endWord() {
    const {word} = this
    if (word === null) return
    this.word = null
    if (this.terminatorNext) {
      this.terminators.push(word)
      this.terminatorNext = false
    } else if (HEREDOC.test(word)) {
      const named = word.replace(HEREDOC, '')
      if (named === '') this.terminatorNext = true
      else this.terminators.push(named)
    } else this.segment.push(word)
  }

  private endSegment() {
    this.endWord()
    if (this.segment.length > 0) this.out.push(this.segment)
    this.segment = []
  }

  private skipHeredocs() {
    for (const terminator of this.terminators.splice(0)) this.skipTo(terminator)
  }

  private skipTo(terminator: string) {
    while (this.index < this.command.length) {
      const end = this.command.indexOf('\n', this.index)
      const line = this.command.slice(
        this.index,
        end === -1 ? this.command.length : end
      )
      this.index = end === -1 ? this.command.length : end + 1
      if (line.trim() === terminator) return
    }
  }
}

/**
 * The words from the program on, without the wrappers, shell keywords,
 * assignments and flags that stand before it.
 */
function unwrapped(words: readonly string[]) {
  let flagsWithValue = NO_FLAGS
  let index = 0
  while (index < words.length) {
    const word = words[index] ?? ''
    flagsWithValue = PREFIXES.get(word) ?? flagsWithValue
    if (flagsWithValue.has(word)) index += 2
    else if (isNotProgram(word) || DURATION.test(word)) index++
    else break
  }
  return words.slice(index)
}

/**
 * The words of each pipeline segment from its program on, where a quoted span
 * hides its operators and `sh -c <string>` becomes the segments of the string.
 */
function commandWords(command: string): string[][] {
  return new Reader(command).read().flatMap(segment => {
    const words = unwrapped(segment)
    const [program] = words
    const script = words[words.findIndex(word => DASH_C.test(word)) + 1]
    if (
      program !== undefined &&
      SHELLS.has(leaf(program)) &&
      words.some(word => DASH_C.test(word)) &&
      script !== undefined
    )
      return commandWords(script)
    return words.length === 0 ? [] : [words]
  })
}

/**
 * The program words of each segment as bare names, a nudge that misses a
 * program run through a quoted `$(...)` or backticks, `eval`, `xargs`, a
 * script, or a wrapper that `PREFIXES` does not name.
 */
function programWords(command: string) {
  return commandWords(command).map(words =>
    words.filter(word => !isNotProgram(word)).map(word => leaf(word))
  )
}

export const ShellWords = {commandWords, programWords, isNotProgram, leaf}
