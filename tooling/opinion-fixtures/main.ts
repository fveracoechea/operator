import {BunRuntime, BunServices} from '@effect/platform-bun'
import {Effect, Layer, Logger} from 'effect'
import {CliConfig, Command, GlobalFlag} from 'effect/cli'

import {Files} from '../../src/lib/files.ts'
import {PackageRoot} from '../../src/lib/package-root.ts'
import {DomainSpecificAgents} from '../../src/modules/domain-specific-agents/main.ts'
import {Git} from '../../src/modules/git/main.ts'
import {Review} from '../../src/modules/review/main.ts'
import {Skills} from '../../src/modules/skills/main.ts'
import {Workflow} from '../../src/modules/workflow/main.ts'
import {opinionFixtures} from './command.ts'

/**
 * The variable each embedded host points at its own empty home, set for the
 * whole run so that hosts that end out of order never restore it to unset and
 * let a later host load the developer's own skills.
 */
const TEST_HOME = 'OPENCODE_TEST_HOME'

const emptyHome = Effect.gen(function* () {
  Bun.env[TEST_HOME] = yield* Files.tempFolder
})

const AppLayer = Layer.mergeAll(
  Workflow.layer,
  Skills.layer,
  DomainSpecificAgents.layer({agents: Review.agents}),
  CliConfig.layer({builtIns: [GlobalFlag.Help]}),
  Layer.succeed(Logger.LogToStderr, true),
  BunServices.layer
).pipe(Layer.provideMerge(Git.layer))

Effect.gen(function* () {
  yield* emptyHome
  const version = yield* PackageRoot.version
  yield* Command.run(opinionFixtures, {version})
}).pipe(
  Effect.scoped,
  Effect.provideService(Workflow.Directory, PackageRoot.path),
  Effect.provide(AppLayer),
  BunRuntime.runMain
)
