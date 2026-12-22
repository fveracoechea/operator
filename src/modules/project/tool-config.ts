import type {ProjectRoot} from './schemas.ts'

import {Effect, Option, Predicate} from 'effect'

import {Files} from '../../lib/files.ts'
import {ConfigUnreadable} from './errors.ts'

export interface ToolConfigInput {
  readonly root: ProjectRoot
  readonly file: string
  readonly key: string
}

interface ParseInput {
  readonly path: string
  readonly file: string
}

type ConfigFunction = () => unknown

const JSON_CONFIG = /\.jsonc?$/u

function isConfigFunction(value: unknown): value is ConfigFunction {
  return Predicate.isFunction(value)
}

function unreadable(file: string) {
  return (error: unknown) =>
    new ConfigUnreadable({
      file,
      reason: error instanceof Error ? error.message : String(error),
    })
}

const parseJson = Effect.fnUntraced(function* (input: ParseInput) {
  const {path, file} = input
  const text = yield* Files.readText(path)
  if (Option.isNone(text))
    return yield* new ConfigUnreadable({file, reason: `${file} does not exist`})
  return yield* Files.parseJsonc(text.value).pipe(
    Effect.mapError(unreadable(file))
  )
})

/**
 * Drops the file from Bun's module registry first, since the config may have
 * changed since the last edit and Bun keys that cache by path alone.
 */
const importFresh = Effect.fnUntraced(function* (input: ParseInput) {
  const {path, file} = input
  // oxlint-disable-next-line typescript/no-dynamic-delete -- Bun's registry is keyed by the absolute path
  delete require.cache[path]
  const module = yield* Effect.tryPromise({
    try: (): Promise<unknown> => import(path),
    catch: unreadable(file),
  })
  const config = Predicate.hasProperty(module, 'default')
    ? module.default
    : undefined
  if (!isConfigFunction(config)) return config
  return yield* Effect.tryPromise({
    try: () => Promise.resolve(config()),
    catch: unreadable(file),
  })
})

function isJsonConfig(file: string) {
  const name = file.split('/').at(-1) ?? file
  return JSON_CONFIG.test(name) || name.startsWith('.')
}

export const ToolConfig = {
  toolConfig: Effect.fn('Project.toolConfig')(function* (
    input: ToolConfigInput
  ) {
    const {root, file, key} = input
    const path = `${root}/${file}`
    const config = isJsonConfig(file)
      ? yield* parseJson({path, file})
      : yield* importFresh({path, file})
    return Predicate.hasProperty(config, key) ? config[key] : undefined
  }),
}
