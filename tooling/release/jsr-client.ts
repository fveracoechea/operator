import {Effect, Schema} from 'effect'

import {repoRoot} from '../skill-tree.ts'

/**
 * The official client at the version the development dependencies pin, so a
 * release never runs a client this machine happens to have.
 */
const CLIENT = `${repoRoot}/node_modules/.bin/jsr`

const Meta = Schema.Struct({
  versions: Schema.Record(Schema.String, Schema.Unknown),
})

/** One version of a JSR package, such as `@fveracoechea/operator` at `4.0.0`. */
export interface PackageVersion {
  readonly name: string
  readonly version: string
}

/** The JSR client refused the artifact, or could not reach JSR. */
export class JsrFailed extends Schema.TaggedError<JsrFailed>()('JsrFailed', {
  args: Schema.Array(Schema.String),
  exitCode: Schema.Number,
}) {
  override get message() {
    return `jsr ${this.args.join(' ')} exited ${this.exitCode}`
  }
}

interface ClientInput {
  readonly out: string
  readonly args: readonly string[]
}

/** Runs the client in the artifact, streaming its report through. */
const client = Effect.fnUntraced(function* (input: ClientInput) {
  const {out, args} = input
  const exitCode = yield* Effect.promise(
    async () =>
      Bun.spawn(['bun', CLIENT, ...args], {
        cwd: out,
        stdout: 'inherit',
        stderr: 'inherit',
      }).exited
  )
  if (exitCode !== 0) return yield* new JsrFailed({args, exitCode})
})

/** Whether JSR already holds `version` of the package. */
const hasVersion = Effect.fnUntraced(function* (input: PackageVersion) {
  const {name, version} = input
  const response = yield* Effect.promise(async () =>
    fetch(`https://jsr.io/${name}/meta.json`)
  )
  if (response.status === 404) return false
  if (!response.ok)
    return yield* Effect.die(`jsr.io answered ${response.status} for ${name}`)
  const meta = yield* Effect.promise(async () => response.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Meta)),
    Effect.orDie
  )
  return Object.hasOwn(meta.versions, version)
})

/**
 * The official JSR client, run in a staged artifact: `dryRun` checks it the way
 * JSR would accept it with no credential and no upload.
 *
 * @see tooling/README.md, section `release/`
 */
export const JsrClient = {
  dryRun: (out: string) => client({out, args: ['publish', '--dry-run']}),
  publish: (out: string) => client({out, args: ['publish']}),
  hasVersion,
}
