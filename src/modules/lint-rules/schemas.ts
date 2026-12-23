import {Effect, Schema} from 'effect'

const Path = Schema.NonEmptyString

const Paths = Schema.Array(Path)

const Entry = Schema.String.check(Schema.isPattern(/^[^/\\]+\.[cm]?[jt]sx?$/u))

const Entries = Schema.Array(Entry)

/**
 * Where a project keeps its modules, library, callers and tooling, read by
 * every deep-module rule and by `operator structure` from `settings.operator`
 * in the oxlint config, with each path relative to `projectRoot`.
 */
export const Layout = Schema.Struct({
  projectRoot: Path.pipe(Schema.withDecodingDefaultKey(Effect.succeed('.'))),
  applicationRoots: Paths.check(Schema.isMinLength(1)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(['src']))
  ),
  moduleRoots: Schema.optionalKey(Paths.check(Schema.isMinLength(1))),
  modulesRoot: Schema.optionalKey(Path),
  routesRoot: Path.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed('src/routes'))
  ),
  libraryRoots: Paths.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(['src/lib']))
  ),
  toolingRoots: Paths.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(['tooling']))
  ),
  callerRoots: Paths.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  workflowRoots: Paths.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  workflowCallers: Paths.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  aliases: Schema.Record(Path, Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({'@/': 'src/'}))
  ),
  objectEntries: Entries.check(Schema.isMinLength(1)).pipe(
    Schema.withDecodingDefaultKey(
      Effect.succeed([
        'main.ts',
        'main.server.ts',
        'main.tsx',
        'main.server.tsx',
      ])
    )
  ),
  schemaEntries: Entries.pipe(
    Schema.withDecodingDefaultKey(
      Effect.succeed(['schemas.ts', 'schemas.generated.ts'])
    )
  ),
  frameworkEntries: Entries.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(['$functions.ts']))
  ),
  selectorSubmodules: Schema.Array(
    Schema.String.check(Schema.isPattern(/^[^/\\]+$/u))
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed(['selectors']))),
  exclusions: Paths.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  environmentEntries: Paths.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  testScopes: Schema.Record(Path, Path).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({}))
  ),
  allowedFiles: Paths.pipe(
    Schema.withDecodingDefaultKey(
      Effect.succeed([
        'src/router.tsx',
        'src/routeTree.gen.ts',
        'src/client.tsx',
        'src/server.ts',
        'src/start.ts',
      ])
    )
  ),
  capabilities: Schema.Array(
    Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u))
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type Layout = typeof Layout.Type
