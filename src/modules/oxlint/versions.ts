import type {ProjectRoot} from '../project/main.ts'

import {Effect, Option, Schema} from 'effect'

import {Files} from '../../lib/files.ts'
import {Subprocess} from '../../lib/subprocess.ts'
import {NotConfigured, RegistryUnreachable} from './errors.ts'
import {Lockfile, Manifest, OxlintVersion, REVIEWED_FIELD} from './schemas.ts'

const reviewed = Effect.fnUntraced(function* (root: ProjectRoot) {
  const notConfigured = new NotConfigured({root, missing: 'reviewed-version'})
  const manifest = yield* Files.readJson({
    path: `${root}/package.json`,
    schema: Manifest,
  }).pipe(
    Effect.mapError(
      ({message}) =>
        new NotConfigured({
          root,
          missing: 'parsable-manifest',
          reason: message,
        })
    )
  )
  const field = manifest.pipe(
    Option.flatMap(fields => Option.fromNullishOr(fields[REVIEWED_FIELD])),
    Option.filter(value => typeof value === 'string'),
    Option.map(value => value.trim()),
    Option.filter(value => value !== '')
  )
  if (Option.isNone(field)) return yield* notConfigured
  return field.value
})

/**
 * The oxlint `bun.lock` pins, so nothing has to be installed; `bun.lock` is
 * JSONC, and the last `@` of `oxlint@1.83.0` splits a scoped name too.
 */
const installed = Effect.fnUntraced(function* (root: ProjectRoot) {
  const text = yield* Files.readText(`${root}/bun.lock`)
  if (Option.isNone(text))
    return yield* new NotConfigured({root, missing: 'lockfile'})
  const notPinned = new NotConfigured({root, missing: 'locked-oxlint'})
  const parsed = yield* Files.parseJsonc(text.value).pipe(
    Effect.mapError(() => notPinned)
  )
  const lockfile = yield* Schema.decodeUnknownEffect(Lockfile)(parsed).pipe(
    Effect.mapError(() => notPinned)
  )
  const [resolved] = lockfile.packages.oxlint
  return yield* Schema.decodeEffect(OxlintVersion)(
    resolved.slice(resolved.lastIndexOf('@') + 1)
  ).pipe(Effect.mapError(() => notPinned))
})

/**
 * The newest oxlint on the registry that `bun info` reads from the
 * environment and `bunfig.toml`, run under the running Bun with BUN_BE_BUN set,
 * as `Oxlint.rules` runs oxlint.
 */
const latest = Effect.gen(function* () {
  const result = yield* Subprocess.run({
    cmd: [process.execPath, 'info', 'oxlint', 'version'],
    env: {BUN_BE_BUN: '1'},
  })
  const output = result.stderr.trim()
  if (result.exitCode !== 0) return yield* new RegistryUnreachable({output})
  return yield* Schema.decodeEffect(OxlintVersion)(result.stdout.trim()).pipe(
    Effect.mapError(
      () =>
        new RegistryUnreachable({
          output: `not an oxlint version: ${result.stdout.trim()}`,
        })
    )
  )
})

/**
 * The reviewed and the installed oxlint, where a reviewed version that is not a
 * version is no reviewed version, since no release range starts there.
 */
const range = Effect.fnUntraced(function* (root: ProjectRoot) {
  const field = yield* reviewed(root)
  const decoded = Schema.decodeOption(OxlintVersion)(field)
  if (Option.isNone(decoded))
    return yield* new NotConfigured({root, missing: 'reviewed-version'})
  return {reviewed: decoded.value, installed: yield* installed(root)}
})

/** The versions the drift check and the rule changes compare. */
export const Versions = {reviewed, installed, latest, range}
