import {Effect, Option, Schema} from 'effect'
import {join} from 'node:path'

import {Files} from '../../src/lib/files.ts'
import {Subprocess} from '../../src/lib/subprocess.ts'

/** The command lines a smoke runs, in order, each of which must exit 0. */
const ARGS: readonly (readonly string[])[] = [
  ['--version'],
  ['--help'],
  ['workflow', '--help'],
]

/** JSR's npm registry, which serves every JSR package under the `@jsr` scope. */
const JSR_NPM_REGISTRY = 'https://npm.jsr.io'

const ArtifactManifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  bin: Schema.Struct({operator: Schema.String}),
  dependencies: Schema.Record(Schema.String, Schema.String),
})

const JsrConfig = Schema.Struct({
  exports: Schema.Record(Schema.String, Schema.String),
})

/** An installed bin that exited non-zero, or printed another version. */
export class SmokeFailed extends Schema.TaggedError<SmokeFailed>()(
  'SmokeFailed',
  {
    args: Schema.Array(Schema.String),
    exitCode: Schema.Number,
    stdout: Schema.String,
    stderr: Schema.String,
  }
) {
  override get message() {
    return `operator ${this.args.join(' ')} exited ${this.exitCode}:\n${this.stderr || this.stdout}`
  }
}

/** A package Bun could not install into the consumer. */
export class InstallFailed extends Schema.TaggedError<InstallFailed>()(
  'InstallFailed',
  {spec: Schema.String, stderr: Schema.String}
) {
  override get message() {
    return `bun add ${this.spec} failed:\n${this.stderr}`
  }
}

export interface Run {
  readonly args: readonly string[]
  readonly stdout: string
}

export interface Smoked {
  readonly version: string
  readonly runs: readonly Run[]
}

/**
 * A bin installed in the Consumer Project at `root`, which must print
 * `version`.
 */
export interface BinInput {
  readonly root: string
  readonly bin: string
  readonly version: string
}

export interface ArtifactInput {
  readonly out: string
}

export interface PublishedInput {
  readonly name: string
  readonly version: string
  readonly bin: string
}

/** The name JSR's npm registry gives a package, `@jsr/<scope>__<name>`. */
function npmName(name: string) {
  return `@jsr/${name.replace(/^@/u, '').replace('/', '__')}`
}

const readJson = Effect.fnUntraced(function* <S extends Schema.Top>(
  path: string,
  schema: S
) {
  const read = yield* Files.readJson({path, schema}).pipe(Effect.orDie)
  if (Option.isNone(read)) return yield* Effect.die(`${path} is missing`)
  return read.value
})

/** A new, empty Consumer Project, whose `bunfig.toml` holds `bunfig`. */
const consumer = Effect.fnUntraced(function* (bunfig: string) {
  const root = yield* Files.tempFolder
  yield* Files.writeText({
    path: join(root, 'package.json'),
    text: '{"name":"consumer","type":"module","private":true}\n',
  })
  yield* Files.writeText({path: join(root, 'bunfig.toml'), text: bunfig})
  return root
})

const install = Effect.fnUntraced(function* (root: string, spec: string) {
  const added = yield* Subprocess.run({
    cmd: ['bun', 'add', '--exact', '--ignore-scripts', spec],
    cwd: root,
  })
  if (added.exitCode !== 0)
    return yield* new InstallFailed({spec, stderr: added.stderr})
})

/**
 * Runs each command line through the installed bin, as a Bun consumer of JSR
 * does.
 */
const runBin = Effect.fnUntraced(function* (input: BinInput) {
  const {root, bin, version} = input
  const runs = yield* Effect.forEach(ARGS, args =>
    Effect.gen(function* () {
      const ran = yield* Subprocess.run({cmd: ['bun', bin, ...args], cwd: root})
      const versionOk = args[0] !== '--version' || ran.stdout === `${version}\n`
      if (ran.exitCode !== 0 || !versionOk)
        return yield* new SmokeFailed({args, ...ran})
      return {args, stdout: ran.stdout} satisfies Run
    })
  )
  return {version, runs} satisfies Smoked
})

/**
 * Installs a staged artifact the way JSR's npm registry serves it, a tarball of
 * the same files under JSR's own `package.json` with no bin, then runs the bin
 * by its path.
 *
 * @see tooling/README.md, section `release/`
 */
const artifact = Effect.fnUntraced(function* (input: ArtifactInput) {
  const {out} = input
  const manifest = yield* readJson(join(out, 'package.json'), ArtifactManifest)
  const {exports} = yield* readJson(join(out, 'jsr.json'), JsrConfig)
  const work = yield* Files.tempFolder
  const pkg = join(work, 'package')
  const paths = yield* Files.glob({cwd: out, pattern: '**'})
  yield* Effect.forEach(paths, path =>
    Files.copy({from: join(out, path), to: join(pkg, path)})
  )
  const name = npmName(manifest.name)
  yield* Files.writeText({
    path: join(pkg, 'package.json'),
    text: `${JSON.stringify({
      name,
      version: manifest.version,
      type: 'module',
      dependencies: manifest.dependencies,
      exports,
    })}\n`,
  })
  const packed = yield* Subprocess.run({
    cmd: ['bun', 'pm', 'pack', '--ignore-scripts', '--destination', work],
    cwd: pkg,
  })
  const [tarball] = yield* Files.glob({cwd: work, pattern: '*.tgz'})
  if (packed.exitCode !== 0 || tarball === undefined)
    return yield* Effect.die(`bun pm pack failed:\n${packed.stderr}`)
  const root = yield* consumer('')
  yield* install(root, join(work, tarball))
  return yield* runBin({
    root,
    bin: join(root, 'node_modules', name, manifest.bin.operator),
    version: manifest.version,
  })
})

/** Installs a published version from JSR's npm registry, then runs its bin. */
const published = Effect.fnUntraced(function* (input: PublishedInput) {
  const {name, version, bin} = input
  const root = yield* consumer(
    `[install.scopes]\n"@jsr" = "${JSR_NPM_REGISTRY}"\n`
  )
  yield* install(root, `${name}@npm:${npmName(name)}@${version}`)
  return yield* runBin({
    root,
    bin: join(root, 'node_modules', name, bin),
    version,
  })
})

export const Smoke = {artifact, published}
