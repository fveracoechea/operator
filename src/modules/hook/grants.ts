import {Config, Effect, Option} from 'effect'
import {homedir} from 'node:os'

import {Files} from '../../lib/files.ts'

/** A session id names its grant file, so only a filename-safe id has one. */
const SESSION_ID = /^[\w-]{1,128}$/u

/**
 * The grant folder sits in the user's own state folder, never the shared temp
 * folder, so no other local user can plant or read a grant, and with no `HOME`
 * set it is under the home folder the system names, so a Hook can always read
 * a grant.
 */
const grantFolder = Effect.gen(function* () {
  const stateHome = yield* Config.option(Config.String('XDG_STATE_HOME'))
  if (Option.isSome(stateHome) && stateHome.value !== '')
    return `${stateHome.value}/operator/adr-gate`
  const named = yield* Config.option(Config.String('HOME'))
  const home = named.pipe(
    Option.filter(folder => folder !== ''),
    Option.getOrElse(homedir)
  )
  return `${home}/.local/state/operator/adr-gate`
}).pipe(Effect.orDie)

const grantFile = Effect.fnUntraced(function* (session: string) {
  if (!SESSION_ID.test(session)) return Option.none<string>()
  const folder = yield* grantFolder
  return Option.some(`${folder}/${session}`)
})

const GRANT_FORMAT = 'operator-adr-grant-v1\n'

export const Grants = {
  grant: Effect.fn('Hook.grant')(function* (session: string) {
    const file = yield* grantFile(session)
    if (Option.isSome(file))
      yield* Files.writePrivate({path: file.value, text: GRANT_FORMAT})
  }),
  granted: Effect.fn('Hook.granted')(function* (session: string) {
    const file = yield* grantFile(session)
    if (Option.isNone(file)) return false
    const grant = yield* Files.readText(file.value).pipe(
      Effect.catchDefect(() => Effect.succeedNone)
    )
    return Option.contains(grant, GRANT_FORMAT)
  }),
  revoke: Effect.fn('Hook.revoke')(function* (session: string) {
    const file = yield* grantFile(session)
    if (Option.isSome(file)) yield* Files.remove(file.value)
  }),
}
