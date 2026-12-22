import {Effect, Option} from 'effect'

import {Files} from '../../lib/files.ts'

export interface CommitInput {
  readonly command: string
  readonly root: string
}

/** `:` in a message line, `=` in a `--trailer` value. */
const TRAILER = /co-authored-by\s*[:=]/iu

/** `git commit`, after any global options, but not `git commit-tree`. */
const COMMIT =
  /\bgit(?:\s+(?:-[cC]\s+\S+|--?[\w.-]+(?:=\S+)?))*\s+commit(?![\w-])/u

const MESSAGE_FILE = /\s(?:-F\s*|--file[=\s]+)(?:"([^"]+)"|'([^']+)'|(\S+))/gu

/**
 * A message file's text, where a path that is not a readable file, such as a
 * missing one or a folder, holds no message.
 */
const fileText = Effect.fn('CoAuthoredBy.fileText')(function* (path: string) {
  if (!(yield* Files.isFile(path))) return ''
  const text = yield* Files.readText(path)
  return Option.getOrElse(text, () => '')
})

/**
 * Whether a `git commit` in `command` writes a Co-authored-by trailer, read
 * from the whole command text, since an earlier part may write the message
 * file or variable, and from each `-F`/`--file` after the commit, resolved
 * against `root`, where `-F -` is stdin, already in the text.
 */
const writesTrailer = Effect.fn('CoAuthoredBy.writesTrailer')(function* (
  input: CommitInput
) {
  const {command, root} = input
  const found = COMMIT.exec(command)
  if (found === null) return false
  if (TRAILER.test(command)) return true
  for (const match of command.slice(found.index).matchAll(MESSAGE_FILE)) {
    const name = match[1] ?? match[2] ?? match[3] ?? '-'
    if (name === '-') continue
    const text = yield* fileText(Files.resolve({root, path: name}))
    if (TRAILER.test(text)) return true
  }
  return false
})

export const CoAuthoredBy = {
  reason:
    'Commit messages carry no Co-authored-by trailer. Remove every Co-authored-by line from the message, then commit again.',
  writesTrailer,
}
