import {Console, Effect, Schedule, Schema} from 'effect'
import {Command, Flag} from 'effect/cli'
import {join} from 'node:path'

import {Files} from '../../src/lib/files.ts'
import {repoRoot} from '../skill-tree.ts'
import {Artifact} from './artifact.ts'
import {JsrClient} from './jsr-client.ts'
import {Publication} from './publication.ts'
import {Smoke} from './smoke.ts'

const Manifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  bin: Schema.Struct({operator: Schema.String}),
})

/**
 * JSR builds the npm tarball after a publication, so the first installs can
 * miss it, and twenty tries 30 seconds apart bound the wait.
 */
const REGISTRY_RETRY = {schedule: Schedule.spaced('30 seconds'), times: 19}

const out = Flag.String('out').pipe(
  Flag.withDescription('The folder the artifact is staged in'),
  Flag.withDefault('dist')
)

function outPath(path: string) {
  return Files.resolve({root: process.cwd(), path})
}

const stage = Command.make('stage', {out}, config =>
  Effect.gen(function* () {
    const staged = yield* Artifact.stage({
      root: repoRoot,
      out: outPath(config.out),
    })
    yield* Console.log(
      `Staged ${staged.name}@${staged.version} in ${staged.out}`
    )
  })
).pipe(
  Command.withDescription(
    'Writes the release artifact that JSR publishes and Nix installs'
  )
)

const check = Command.make('check', {out}, config =>
  Effect.gen(function* () {
    const staged = yield* Artifact.stage({
      root: repoRoot,
      out: outPath(config.out),
    })
    yield* JsrClient.dryRun(staged.out)
    yield* Console.log(`JSR accepts ${staged.name}@${staged.version}`)
  })
).pipe(
  Command.withDescription(
    'Stages the artifact and runs the official JSR client on it as a dry run, with no credential and no upload'
  )
)

const smoke = Command.make('smoke', {out}, config =>
  Effect.gen(function* () {
    const staged = yield* Artifact.stage({
      root: repoRoot,
      out: outPath(config.out),
    })
    const smoked = yield* Smoke.artifact({out: staged.out})
    yield* Console.log(
      smoked.runs.map(run => `operator ${run.args.join(' ')}: ok`).join('\n')
    )
  })
).pipe(
  Command.withDescription(
    "Installs the artifact the way JSR's npm registry serves it, then runs operator --version, --help and workflow --help"
  )
)

const publish = Command.make('publish', {out}, config =>
  Effect.gen(function* () {
    const planned = yield* Publication.publish({out: outPath(config.out)})
    yield* Console.log(
      planned.status === 'publish'
        ? `Delivered: ${planned.steps.join(', ')}`
        : planned.status === 'held'
          ? `Holding: ${planned.pending.length} pending changeset(s)`
          : 'Released already: JSR holds this version under its tag'
    )
  })
).pipe(
  Command.withDescription(
    'Publishes the version package.json holds to JSR, then cuts its tag and GitHub Release, sending only what is missing'
  )
)

const verify = Command.make('verify', {}, () =>
  Effect.gen(function* () {
    const manifest = yield* Files.readJson({
      path: join(repoRoot, 'package.json'),
      schema: Manifest,
    }).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie)
    const smoked = yield* Smoke.published({
      name: manifest.name,
      version: manifest.version,
      bin: manifest.bin.operator,
    }).pipe(
      Effect.scoped,
      Effect.retry({
        ...REGISTRY_RETRY,
        while: error => error._tag === 'InstallFailed',
      })
    )
    yield* Console.log(
      `${manifest.name}@${smoked.version} installs from JSR and runs`
    )
  })
).pipe(
  Command.withDescription(
    "Installs the version package.json holds from JSR's npm registry, then runs its bin"
  )
)

/**
 * `bun tooling/release/main.ts <command>`: the release of operator, through
 * one artifact that JSR publishes and the Nix flake installs.
 */
export const release = Command.make('release').pipe(
  Command.withDescription('Stages, checks and publishes the operator release'),
  Command.withSubcommands([stage, check, smoke, publish, verify])
)
