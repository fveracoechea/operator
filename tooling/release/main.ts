import {BunRuntime, BunServices} from '@effect/platform-bun'
import {Effect, Layer, Logger} from 'effect'
import {CliConfig, Command, GlobalFlag} from 'effect/cli'

import {PackageRoot} from '../../src/lib/package-root.ts'
import {release} from './command.ts'

const AppLayer = Layer.mergeAll(
  CliConfig.layer({builtIns: [GlobalFlag.Help]}),
  Layer.succeed(Logger.LogToStderr, true),
  BunServices.layer
)

Effect.gen(function* () {
  const version = yield* PackageRoot.version
  yield* Command.run(release, {version})
}).pipe(Effect.scoped, Effect.provide(AppLayer), BunRuntime.runMain)
