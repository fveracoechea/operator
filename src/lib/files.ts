import {Effect, Option, Schema} from 'effect'
import {constants} from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {
  basename,
  dirname,
  posix,
  relative as relativePath,
  resolve as resolvePath,
  sep,
} from 'node:path'

export interface WriteTextInput {
  readonly path: string
  readonly text: string
}

/** A path, relative to `root` unless it is absolute. */
export interface ResolveInput {
  readonly root: string
  readonly path: string
}

/** A pattern such as `**\/*.md`, matched against the files under `cwd`. */
export interface GlobInput {
  readonly cwd: string
  readonly pattern: string
}

/** One name in a folder, which is a file, a folder, or neither, such as a link. */
export interface FolderEntry {
  readonly name: string
  readonly isFile: boolean
  readonly isFolder: boolean
}

export interface CopyInput {
  readonly from: string
  readonly to: string
}

export interface ReadJsonInput<S extends Schema.Top> {
  readonly path: string
  readonly schema: S
}

export interface WriteJsonInput<S extends Schema.Top> {
  readonly path: string
  readonly schema: S
  readonly value: S['Type']
}

const exists = Effect.fnUntraced(function* (path: string) {
  return yield* Effect.promise(() => Bun.file(path).exists())
})

const readText = Effect.fnUntraced(function* (path: string) {
  if (!(yield* exists(path))) return Option.none<string>()
  const text = yield* Effect.promise(() => Bun.file(path).text())
  return Option.some(text)
})

const writeText = Effect.fnUntraced(function* (input: WriteTextInput) {
  const {path, text} = input
  yield* Effect.promise(() => Bun.write(path, text))
})

export class PrivateWriteFailed extends Schema.TaggedError<PrivateWriteFailed>()(
  'Files.PrivateWriteFailed',
  {}
) {}

function privateIo<A>(operation: () => Promise<A>) {
  return Effect.tryPromise({
    try: operation,
    catch: error => {
      if (
        error instanceof Error &&
        'code' in error &&
        typeof error.code === 'string' &&
        /^E[A-Z][A-Z0-9]+$/u.test(error.code)
      )
        return new PrivateWriteFailed()
      throw error
    },
  })
}

/** The kernel's own limit on links in one path, so a link loop ends. */
const MAX_LINK_HOPS = 40

function resolve(input: ResolveInput) {
  const {root, path} = input
  return resolvePath(root, path)
}

function relative(input: ResolveInput) {
  const {root} = input
  return relativePath(root, resolve(input)).split(sep).join('/')
}

const entries = Effect.fnUntraced(function* (folder: string) {
  const found = yield* Effect.promise(() =>
    readdir(folder, {withFileTypes: true}).catch(() => [])
  )
  return found.map((entry): FolderEntry => ({
    name: entry.name,
    isFile: entry.isFile(),
    isFolder: entry.isDirectory(),
  }))
})

const glob = Effect.fnUntraced(function* (input: GlobInput) {
  const {cwd, pattern} = input
  const found = yield* Effect.promise(() =>
    Array.fromAsync(new Bun.Glob(pattern).scan({cwd, onlyFiles: true})).catch(
      (): string[] => []
    )
  )
  return found.toSorted()
})

function isFolder(path: string) {
  return Effect.promise(() =>
    stat(path)
      .then(found => found.isDirectory())
      .catch(() => false)
  )
}

/** A regular file, or a link to one; a pipe, a device or a folder is not. */
function isFile(path: string) {
  return Effect.promise(() =>
    stat(path)
      .then(found => found.isFile())
      .catch(() => false)
  )
}

const linkTarget = Effect.fnUntraced(function* (path: string) {
  const isLink = yield* Effect.promise(() =>
    lstat(path)
      .then(found => found.isSymbolicLink())
      .catch(() => false)
  )
  if (!isLink) return Option.none<string>()
  const target = yield* Effect.promise(() => readlink(path))
  return Option.some(resolvePath(dirname(path), target))
})

/**
 * Follows a linked leaf, then takes the real path of the deepest folder that
 * exists, and an unreadable folder keeps its path as written.
 */
const canonical = Effect.fnUntraced(function* (input: ResolveInput) {
  let path = resolve(input)
  for (let hops = 0; hops < MAX_LINK_HOPS; hops += 1) {
    const target = yield* linkTarget(path)
    if (Option.isNone(target)) break
    path = target.value
  }
  let folder = path
  let tail = ''
  while (folder !== dirname(folder) && !(yield* isFolder(folder))) {
    tail = `/${basename(folder)}${tail}`
    folder = dirname(folder)
  }
  const real = yield* Effect.promise(() => realpath(folder).catch(() => folder))
  if (real !== '/') return `${real}${tail}`
  return tail === '' ? '/' : tail
})

/**
 * Copies with its mode into folders it creates through Node's exclusive
 * `copyFile`, since no Bun API refuses to replace a file, and gives false when
 * `to` exists, even as a dangling link.
 */
const copyNew = Effect.fnUntraced(function* (input: CopyInput) {
  const {from, to} = input
  yield* Effect.promise(() => mkdir(dirname(to), {recursive: true}))
  return yield* Effect.promise(() =>
    copyFile(from, to, constants.COPYFILE_EXCL)
      .then(() => true)
      .catch((error: unknown) => {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'EEXIST'
        )
          return false
        throw error
      })
  )
})

/** Text that is not JSON with comments, with what Bun's parser said. */
export class JsoncUnparsable extends Schema.TaggedError<JsoncUnparsable>()(
  'Files.JsoncUnparsable',
  {reason: Schema.String}
) {
  override get message() {
    return this.reason
  }
}

/** JSON with comments and trailing commas, as `bun.lock` is written. */
function parseJsonc(text: string) {
  return Effect.try({
    try: (): unknown => Bun.JSONC.parse(text),
    catch: error =>
      new JsoncUnparsable({
        reason: error instanceof Error ? error.message : String(error),
      }),
  })
}

/**
 * Bun's file APIs, each wrapped once in an Effect: a missing file is a value,
 * and any other I/O failure is a defect, since no caller can act on it.
 * `copy` keeps the source's times, so a copied git index keeps the modified
 * time git compares to find racily clean entries.
 */
export const Files = {
  exists,
  isFile,
  isFolder,
  readText,
  writeText,
  resolve,
  relative,
  normalize: (path: string) => posix.normalize(path),
  entries,
  glob,
  canonical,
  parseJsonc,
  writePrivate: Effect.fnUntraced(function* (input: WriteTextInput) {
    const {path, text} = input
    yield* Effect.promise(() =>
      mkdir(dirname(path), {recursive: true, mode: 0o700})
    )
    yield* Effect.promise(() => writeFile(path, text, {mode: 0o600}))
  }),
  replacePrivate: Effect.fnUntraced(function* (input: WriteTextInput) {
    const {path, text} = input
    const temporary = `${path}.${Bun.randomUUIDv7()}.tmp`
    yield* Effect.acquireUseRelease(
      privateIo(() => open(temporary, 'wx', 0o600)),
      file =>
        privateIo(() => file.writeFile(text)).pipe(
          Effect.andThen(privateIo(() => rename(temporary, path)))
        ),
      file =>
        privateIo(() => file.close()).pipe(
          Effect.ensuring(
            privateIo(() => rm(temporary, {force: true})).pipe(
              Effect.catch(() =>
                Effect.logWarning('Could not remove a private temporary file.')
              )
            )
          ),
          Effect.catch(() =>
            Effect.logWarning('Could not close a private temporary file.')
          )
        )
    )
  }),
  copyNew,
  copy: Effect.fnUntraced(function* (input: CopyInput) {
    const {from, to} = input
    const source = Bun.file(from)
    yield* Effect.promise(() => Bun.write(to, source))
    const {atime, mtime} = yield* Effect.promise(() => source.stat())
    yield* Effect.promise(() => utimes(to, atime, mtime))
  }),
  remove: Effect.fnUntraced(function* (path: string) {
    if (yield* exists(path))
      yield* Effect.promise(() => Bun.file(path).delete())
  }),
  readJson: Effect.fnUntraced(function* <S extends Schema.Top>(
    input: ReadJsonInput<S>
  ) {
    const {path, schema} = input
    const text = yield* readText(path)
    if (Option.isNone(text)) return Option.none<S['Type']>()
    const value = yield* Schema.decodeEffect(Schema.fromJsonString(schema))(
      text.value
    )
    return Option.some(value)
  }),
  writeJson: Effect.fnUntraced(function* <S extends Schema.Top>(
    input: WriteJsonInput<S>
  ) {
    const {path, schema, value} = input
    const text = yield* Schema.encodeEffect(
      Schema.fromJsonString(schema, {space: 2})
    )(value)
    const whole = `${path}.${Bun.randomUUIDv7()}.tmp`
    yield* writeText({path: whole, text: `${text}\n`})
    yield* Effect.promise(() => rename(whole, path))
  }),
  tempFolder: Effect.acquireRelease(
    Effect.promise(() => mkdtemp(`${tmpdir()}/operator-`)),
    path =>
      Effect.promise(() => rm(path, {recursive: true, force: true})).pipe(
        Effect.catchDefect(defect =>
          Effect.logWarning(`Could not remove ${path}`, defect)
        )
      )
  ),
}
